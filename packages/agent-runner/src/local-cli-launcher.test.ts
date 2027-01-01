import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { LIFECYCLE_SUCCEEDED, lifecycleFailed, OPENCODE_SETTINGS, pause, REPO_URL, repoNeed, useLauncherHarness } from "./local-cli-launcher.fixtures.js";

describe("LocalCliLauncher", () => {
  const harness = useLauncherHarness();
  const { posts, bodies, cliBodies, installFakeClaude, briefWith, endPosted, endedAgents, tempDir, launch, abort, listEnded } = harness;

  it("rejects with no agent settings when the brief has settings null", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });

    await expect(launch("v1", briefWith({ settings: null }))).rejects.toThrow(new Error("visit v1 has no agent settings"));
  });

  it("posts nothing when the brief has settings null", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    await launch("v1", briefWith({ settings: null })).catch(() => undefined);
    await pause(200);

    expect(posts).toEqual([]);
  });

  it("rejects with no agent command for vendor opencode when the model is opencode/qwen3", async () => {
    installFakeClaude();

    await expect(launch("v1", briefWith({ settings: OPENCODE_SETTINGS }))).rejects.toThrow(new Error("No agent command for vendor opencode"));
  });

  it("posts nothing when the model is opencode/qwen3", async () => {
    installFakeClaude();
    await launch("v1", briefWith({ settings: OPENCODE_SETTINGS })).catch(() => undefined);
    await pause(200);

    expect(posts).toEqual([]);
  });

  it("links no git need checkout when the model is opencode/qwen3", async () => {
    installFakeClaude();
    harness.checkouts.set(REPO_URL, tempDir("launcher-checkout-"));

    await launch("v1", briefWith({ settings: OPENCODE_SETTINGS, needs: repoNeed() })).catch(() => undefined);

    expect(existsSync(join(harness.root, "v1", "repo"))).toBe(false);
  });

  it("posts only a failed lifecycle with the spawn error when claude is not on PATH", async () => {
    vi.stubEnv("PATH", tempDir("launcher-empty-"));

    await launch("v1", briefWith());
    await endPosted();

    expect(cliBodies()).toEqual([{ kind: "lifecycle", phase: "agent", status: "failed", reason: "could not start claude: spawn claude ENOENT" }]);
  });

  it("posts the line then a failed lifecycle with exit code 3 when the CLI exits 3", async () => {
    installFakeClaude({ lines: ['{"type":"result"}'], exitCode: 3 });

    await launch("v1", briefWith());
    await endPosted();

    expect(cliBodies()).toEqual([{ type: "result" }, lifecycleFailed(3)]);
  });

  it("skips the non-JSON line hello and posts the JSON lines around it in order", async () => {
    installFakeClaude({ lines: ['{"step":1}', "hello", '{"step":2}'] });

    await launch("v1", briefWith());
    await endPosted();

    expect(cliBodies()).toEqual([{ step: 1 }, { step: 2 }, LIFECYCLE_SUCCEEDED]);
  });

  it("skips the JSON line written to stderr and posts the stdout line then the succeeded lifecycle", async () => {
    installFakeClaude({ errorLines: ['{"type":"noise"}'], lines: ['{"step":1}'] });

    await launch("v1", briefWith());
    await endPosted();

    expect(cliBodies()).toEqual([{ step: 1 }, LIFECYCLE_SUCCEEDED]);
  });

  describe("prompt post against the floor's 64 KiB record cap", () => {
    const RECORD_CAP_BYTES = 64 * 1024;

    async function promptPostFor(prompt: string): Promise<{ kind: "prompt"; text: string; cut?: true }> {
      installFakeClaude();
      await launch("v1", briefWith({ settings: { model: "claude-sonnet-4-6", prompt, image: "unused" } }));
      await endPosted();

      return bodies().find((body) => (body as { kind?: string }).kind === "prompt") as { kind: "prompt"; text: string; cut?: true };
    }

    it("posts the whole prompt with no cut field when the prompt is 1 KiB", async () => {
      expect(await promptPostFor("p".repeat(1024))).toEqual({ kind: "prompt", text: "p".repeat(1024) });
    });

    it.each([
      { kind: "ASCII letters", prompt: "p".repeat(100 * 1024) },
      { kind: "2-byte characters", prompt: "é".repeat(40_000) },
      { kind: "surrogate-pair emoji", prompt: "😀".repeat(20_000) },
      { kind: "JSON-escaped quotes and newlines", prompt: '"\n'.repeat(50_000) },
    ])("posts a body within 64 KiB cut on a character boundary when the prompt is $kind past the cap", async ({ prompt }) => {
      const posted = await promptPostFor(prompt);

      expect({
        cut: posted.cut,
        fits: Buffer.byteLength(JSON.stringify(posted)) <= RECORD_CAP_BYTES,
        roundTrips: JSON.parse(JSON.stringify(posted)).text === posted.text && prompt.startsWith(posted.text) && !posted.text.endsWith("\uD83D"),
      }).toEqual({ cut: true, fits: true, roundTrips: true });
    });
  });

  it("hands the CLI the whole 200 KiB prompt on stdin", async () => {
    const prompt = "p".repeat(200 * 1024);
    installFakeClaude({ savesStdin: true });

    await launch("v1", briefWith({ settings: { model: "claude-sonnet-4-6", prompt, image: "unused" } }));
    await endPosted();

    expect(readFileSync(join(harness.root, "v1", "stdin.txt"), "utf8")).toEqual(prompt);
  });

  it("lists a failed visit with its own token in ended when the floor answers 503 to the end event", async () => {
    installFakeClaude({ exitCode: 3 });
    harness.answerWith = 503;

    await launch("v1", briefWith());
    await endPosted();
    const ended = await endedAgents();

    expect({ visitId: ended[0]!.visitId, phase: ended[0]!.phase, token: await ended[0]!.token() }).toEqual({ visitId: "v1", phase: "Failed", token: "visit-token-abc" });
  });

  it("lists a succeeded visit in ended when the floor answers 503 to the end event of exit 0", async () => {
    installFakeClaude();
    harness.answerWith = 503;

    await launch("v1", briefWith());
    await endPosted();
    const ended = await endedAgents();

    expect(ended[0]!.phase).toBe("Succeeded");
  });

  it("lists no visit in ended once a visit whose end the floor refused is aborted", async () => {
    installFakeClaude();
    harness.answerWith = 503;

    await launch("v1", briefWith());
    await endPosted();
    await endedAgents();
    await abort("v1");

    expect(await listEnded()).toEqual([]);
  });

  it("lists no visit in ended when it is aborted while its end event is in flight and the floor then answers 503", async () => {
    installFakeClaude();
    harness.answerWith = 503;
    harness.firstAnswerDelayMs = 300;

    await launch("v1", briefWith());
    await endPosted();
    await abort("v1");
    await pause(600);

    expect(await listEnded()).toEqual([]);
  });

  it("lists no visit in ended when its end event was posted", async () => {
    installFakeClaude();

    await launch("v1", briefWith());
    await endPosted();

    expect(await listEnded()).toEqual([]);
  });

  it("posts nothing more once a running visit is aborted", async () => {
    installFakeClaude({ lines: ['{"step":1}'], lingerMs: 30_000 });

    await launch("v1", briefWith());
    await vi.waitFor(() => {
      if (posts.length === 0) throw new Error("first line not posted yet");
    });
    await abort("v1");
    await pause(500);

    expect(cliBodies()).toEqual([{ step: 1 }]);
  });

  it("resolves when a visit it never launched is aborted", async () => {
    await expect(abort("unknown")).resolves.toBeUndefined();
  });

  it("posts both lines then the succeeded lifecycle with the visit token when the CLI exits 0", async () => {
    installFakeClaude({ lines: ['{"step":1}', '{"step":2}'] });

    await launch("v1", briefWith());
    await endPosted();

    expect(posts).toEqual([
      { visitId: "v1", authorization: "Bearer visit-token-abc", body: { step: 1 } },
      { visitId: "v1", authorization: "Bearer visit-token-abc", body: { step: 2 } },
      { visitId: "v1", authorization: "Bearer visit-token-abc", body: LIFECYCLE_SUCCEEDED },
    ]);
  });

  const triageBrief = () =>
    briefWith({
      settings: { model: "claude-sonnet-4-6", prompt: "Triage {issue} for {run_id}", image: "unused" },
      needs: [{ name: "issue", kind: "value", value: "42" }],
    });

  it("gives the CLI the prompt Triage 42 for run-1 when the prompt has issue and run_id placeholders and issue is 42", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await launch("v1", triageBrief());
    await endPosted();

    expect((cliBodies()[0] as { prompt: string }).prompt).toBe("Triage 42 for run-1");
  });

  it("posts the prompt Triage 42 for run-1 before the first CLI line when the issue is 42", async () => {
    installFakeClaude({ lines: ['{"step":1}'] });

    await launch("v1", triageBrief());
    await endPosted();

    expect(bodies().slice(0, 2)).toEqual([{ kind: "prompt", text: "Triage 42 for run-1" }, { step: 1 }]);
  });

  it("gives the CLI the flag --dangerously-skip-permissions when the permission is bypass", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    harness.useLauncher("bypass");

    await launch("v1", briefWith());
    await endPosted();

    expect((cliBodies()[0] as { argv: string[] }).argv).toContain("--dangerously-skip-permissions");
  });

  it("lists a succeeded visit in ended when the floor answers 500 to the end event of exit 0", async () => {
    installFakeClaude();
    harness.answerWith = 500;

    await launch("v1", briefWith());
    await endPosted();
    const ended = await endedAgents();

    expect(ended[0]!.phase).toBe("Succeeded");
  });

  it("gives the CLI the prompt triage/read when the prompt is line_id/node_id placeholders", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const settings = { model: "claude-sonnet-4-6", prompt: "{line_id}/{node_id}", image: "unused" };

    await launch("v1", briefWith({ settings }));
    await endPosted();

    expect((cliBodies()[0] as { prompt: string }).prompt).toBe("triage/read");
  });

  it("gives the CLI the prompt run-1 beside ${run_id} when the prompt is {run_id} beside ${run_id} and run_id is run-1", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const settings = { model: "claude-sonnet-4-6", prompt: "{run_id} ${run_id}", image: "unused" };

    await launch("v1", briefWith({ settings }));
    await endPosted();

    expect((cliBodies()[0] as { prompt: string }).prompt).toEqual("run-1 ${run_id}");
  });

  it("gives the CLI the prompt Run settled-7 when the need run_id is settled-7", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const settings = { model: "claude-sonnet-4-6", prompt: "Run {run_id}", image: "unused" };

    await launch("v1", briefWith({ settings, needs: [{ name: "run_id", kind: "value", value: "settled-7" }] }));
    await endPosted();

    expect((cliBodies()[0] as { prompt: string }).prompt).toBe("Run settled-7");
  });

  it("posts the refused first line, the second line and the succeeded lifecycle when the floor answers 503 to the first line only", async () => {
    installFakeClaude({ lines: ['{"step":1}', '{"step":2}'] });
    harness.firstAnswerWith = 503;

    await launch("v1", briefWith());
    await endPosted();

    expect({ bodies: cliBodies(), ended: await listEnded() }).toEqual({ bodies: [{ step: 1 }, { step: 2 }, LIFECYCLE_SUCCEEDED], ended: [] });
  });

  it("posts only the line and lists nothing in ended when a visit is aborted after the CLI exited 0 with its line post held", async () => {
    installFakeClaude({ lines: ['{"step":1}'] });
    harness.firstAnswerDelayMs = 300;

    await launch("v1", briefWith());
    await vi.waitFor(() => {
      if (posts.length === 0) throw new Error("line not received yet");
    });
    await pause(100);
    await abort("v1");
    await pause(500);

    expect({ bodies: cliBodies(), ended: await listEnded() }).toEqual({ bodies: [{ step: 1 }], ended: [] });
  });

  it("runs claude when the settings have no model", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await launch("v1", briefWith({ settings: { prompt: "Look around", image: "unused" } }));
    await endPosted();

    expect((cliBodies()[0] as { type: string }).type).toBe("seen");
  });

  it("runs codex when the model is gpt-5-codex", async () => {
    installFakeClaude({ executable: "codex", lines: ['{"type":"codex-ran"}'] });

    await launch("v1", briefWith({ settings: { model: "gpt-5-codex", prompt: "Look around", image: "unused" } }));
    await endPosted();

    expect(cliBodies()[0]).toEqual({ type: "codex-ran" });
  });

  it("runs gemini for model gemini-4-hydrogen and posts its stream lines then the succeeded lifecycle", async () => {
    const streamLines = [
      { type: "init", timestamp: "2026-10-16T09:01:15.013Z", session_id: "s1", model: "gemini-4-hydrogen" },
      { type: "message", timestamp: "2026-10-16T09:01:16.990Z", role: "assistant", content: "ok", delta: true },
      { type: "result", timestamp: "2026-10-16T09:01:17.051Z", status: "success", stats: { total_tokens: 10, input_tokens: 9, output_tokens: 1, cached: 0, input: 9, duration_ms: 20, tool_calls: 0 } },
    ];
    installFakeClaude({ executable: "gemini", lines: streamLines.map((line) => JSON.stringify(line)) });

    await launch("v1", briefWith({ settings: { model: "gemini-4-hydrogen", prompt: "Look around", image: "unused" } }));
    await endPosted();

    expect(cliBodies()).toEqual([...streamLines, LIFECYCLE_SUCCEEDED]);
  });

  it("runs the CLI in an existing folder named for the visit under the root", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await launch("v1", briefWith());
    await endPosted();
    const { cwd } = cliBodies()[0] as { cwd: string };

    expect({ cwd, exists: existsSync(cwd) }).toEqual({ cwd: join(harness.root, "v1"), exists: true });
  });
});
