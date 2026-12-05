import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndedAgent } from "./agent-launcher.js";
import { LocalCliLauncher } from "./local-cli-launcher.js";

interface FloorPost {
  visitId: string;
  authorization: string | undefined;
  body: unknown;
}

interface FakeCli {
  lines?: string[];
  errorLines?: string[];
  exitCode?: number;
  lingerMs?: number;
  printsWhatItSaw?: boolean;
  executable?: string;
}

const GEMINI_SETTINGS = { model: "gemini-2.5-pro", prompt: "hi", image: "unused" };
const LIFECYCLE_SUCCEEDED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };
const lifecycleFailed = (exitCode: number): object => ({ kind: "lifecycle", phase: "agent", status: "failed", exitCode });

describe("LocalCliLauncher", () => {
  const tempDirs: string[] = [];
  const posts: FloorPost[] = [];
  let answerWith = 202;
  let firstAnswerWith: number | undefined;
  let firstAnswerDelayMs = 0;
  let floor: Server;
  let floorUrl: string;
  let root: string;
  let launcherUnderTest: LocalCliLauncher;

  beforeEach(async () => {
    posts.length = 0;
    answerWith = 202;
    firstAnswerWith = undefined;
    firstAnswerDelayMs = 0;
    root = tempDir("launcher-root-");
    launcherUnderTest = new LocalCliLauncher({ root, permission: "acceptEdits" });
    floor = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const visitId = /^\/station-runs\/([^/]+)\/sink$/.exec(request.url ?? "")?.[1] ?? "";
        const postsBefore = posts.length;
        posts.push({ visitId, authorization: request.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
        const { status, delayMs } = answerTo(postsBefore);
        setTimeout(() => response.writeHead(status).end(), delayMs);
      });
    });
    await new Promise<void>((listening) => floor.listen(0, "127.0.0.1", listening));
    floorUrl = `http://127.0.0.1:${(floor.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise((closed) => floor.close(closed));
    tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });

  function answerTo(postsBefore: number): { status: number; delayMs: number } {
    if (postsBefore > 0) return { status: answerWith, delayMs: 0 };

    return { status: firstAnswerWith ?? answerWith, delayMs: firstAnswerDelayMs };
  }

  function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), prefix));
    tempDirs.push(dir);

    return dir;
  }

  function installFakeClaude(cli: FakeCli = {}): void {
    const bin = tempDir("launcher-bin-");
    const { executable = "claude", ...behavior } = cli;
    const config = { lines: [], errorLines: [], exitCode: 0, lingerMs: 0, printsWhatItSaw: false, ...behavior };
    const script = `#!/usr/bin/env node
const config = ${JSON.stringify(config)};
if (config.printsWhatItSaw) console.log(JSON.stringify({ type: "seen", prompt: process.argv.at(-1), argv: process.argv.slice(2), cwd: process.cwd() }));
config.errorLines.forEach((line) => console.error(line));
config.lines.forEach((line) => console.log(line));
setTimeout(() => process.exit(config.exitCode), config.lingerMs);
`;
    writeFileSync(join(bin, executable), script, { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  }

  function briefWith(overrides: Partial<VisitBrief> = {}): VisitBrief {
    return {
      visitId: "v1",
      runId: "run-1",
      lineId: "triage",
      nodeId: "read",
      iteration: 1,
      floorBaseUrl: floorUrl,
      token: "visit-token-abc",
      deadlineMinutes: 20,
      settings: { model: "claude-sonnet-4-6", prompt: "Look around", image: "unused" },
      needs: [],
      produces: [],
      conversation: { mode: "new", save: false },
      ...overrides,
    };
  }

  const bodies = (): unknown[] => posts.map((post) => post.body);

  async function endPosted(): Promise<void> {
    await vi.waitFor(() => {
      if (!bodies().some((body) => (body as { kind?: string }).kind === "lifecycle")) throw new Error("end not posted yet");
    });
  }

  async function endedAgents(): Promise<EndedAgent[]> {
    return vi.waitFor(async () => {
      const agents = await launcherUnderTest.ended();
      if (agents.length === 0) throw new Error("no ended agent yet");

      return agents;
    });
  }

  it("rejects with no agent settings when the brief has settings null", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });

    await expect(launcherUnderTest.launch("v1", briefWith({ settings: null }))).rejects.toThrow(new Error("visit v1 has no agent settings"));
  });

  it("posts nothing when the brief has settings null", async () => {
    installFakeClaude({ lines: ['{"type":"never"}'] });
    await launcherUnderTest.launch("v1", briefWith({ settings: null })).catch(() => undefined);
    await new Promise((passed) => setTimeout(passed, 200));

    expect(posts).toEqual([]);
  });

  it("rejects with no agent command for vendor gemini when the model is gemini-2.5-pro", async () => {
    installFakeClaude();

    await expect(launcherUnderTest.launch("v1", briefWith({ settings: GEMINI_SETTINGS }))).rejects.toThrow(new Error("No agent command for vendor gemini"));
  });

  it("posts nothing when the model is gemini-2.5-pro", async () => {
    installFakeClaude();
    await launcherUnderTest.launch("v1", briefWith({ settings: GEMINI_SETTINGS })).catch(() => undefined);
    await new Promise((passed) => setTimeout(passed, 200));

    expect(posts).toEqual([]);
  });

  it("posts only a failed lifecycle with the spawn error when claude is not on PATH", async () => {
    vi.stubEnv("PATH", tempDir("launcher-empty-"));

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect(bodies()).toEqual([{ kind: "lifecycle", phase: "agent", status: "failed", reason: "could not start claude: spawn claude ENOENT" }]);
  });

  it("posts the line then a failed lifecycle with exit code 3 when the CLI exits 3", async () => {
    installFakeClaude({ lines: ['{"type":"result"}'], exitCode: 3 });

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect(bodies()).toEqual([{ type: "result" }, lifecycleFailed(3)]);
  });

  it("skips the non-JSON line hello and posts the JSON lines around it in order", async () => {
    installFakeClaude({ lines: ['{"step":1}', "hello", '{"step":2}'] });

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect(bodies()).toEqual([{ step: 1 }, { step: 2 }, LIFECYCLE_SUCCEEDED]);
  });

  it("skips the JSON line written to stderr and posts the stdout line then the succeeded lifecycle", async () => {
    installFakeClaude({ errorLines: ['{"type":"noise"}'], lines: ['{"step":1}'] });

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect(bodies()).toEqual([{ step: 1 }, LIFECYCLE_SUCCEEDED]);
  });

  it("lists a failed visit with its own token in ended when the floor answers 503 to the end event", async () => {
    installFakeClaude({ exitCode: 3 });
    answerWith = 503;

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();
    const ended = await endedAgents();

    expect({ visitId: ended[0]!.visitId, phase: ended[0]!.phase, token: await ended[0]!.token() }).toEqual({ visitId: "v1", phase: "Failed", token: "visit-token-abc" });
  });

  it("lists a succeeded visit in ended when the floor answers 503 to the end event of exit 0", async () => {
    installFakeClaude();
    answerWith = 503;

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();
    const ended = await endedAgents();

    expect(ended[0]!.phase).toBe("Succeeded");
  });

  it("lists no visit in ended once a visit whose end the floor refused is aborted", async () => {
    installFakeClaude();
    answerWith = 503;

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();
    await endedAgents();
    await launcherUnderTest.abort("v1");

    expect(await launcherUnderTest.ended()).toEqual([]);
  });

  it("lists no visit in ended when it is aborted while its end event is in flight and the floor then answers 503", async () => {
    installFakeClaude();
    answerWith = 503;
    firstAnswerDelayMs = 300;

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();
    await launcherUnderTest.abort("v1");
    await new Promise((passed) => setTimeout(passed, 600));

    expect(await launcherUnderTest.ended()).toEqual([]);
  });

  it("lists no visit in ended when its end event was posted", async () => {
    installFakeClaude();

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect(await launcherUnderTest.ended()).toEqual([]);
  });

  it("posts nothing more once a running visit is aborted", async () => {
    installFakeClaude({ lines: ['{"step":1}'], lingerMs: 30_000 });

    await launcherUnderTest.launch("v1", briefWith());
    await vi.waitFor(() => {
      if (posts.length === 0) throw new Error("first line not posted yet");
    });
    await launcherUnderTest.abort("v1");
    await new Promise((passed) => setTimeout(passed, 500));

    expect(bodies()).toEqual([{ step: 1 }]);
  });

  it("resolves when a visit it never launched is aborted", async () => {
    await expect(launcherUnderTest.abort("unknown")).resolves.toBeUndefined();
  });

  it("posts both lines then the succeeded lifecycle with the visit token when the CLI exits 0", async () => {
    installFakeClaude({ lines: ['{"step":1}', '{"step":2}'] });

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect(posts).toEqual([
      { visitId: "v1", authorization: "Bearer visit-token-abc", body: { step: 1 } },
      { visitId: "v1", authorization: "Bearer visit-token-abc", body: { step: 2 } },
      { visitId: "v1", authorization: "Bearer visit-token-abc", body: LIFECYCLE_SUCCEEDED },
    ]);
  });

  it("gives the CLI the prompt Triage 42 for run-1 when the prompt has issue and run_id placeholders and issue is 42", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const settings = { model: "claude-sonnet-4-6", prompt: "Triage {issue} for {run_id}", image: "unused" };

    await launcherUnderTest.launch("v1", briefWith({ settings, needs: [{ name: "issue", kind: "value", value: "42" }] }));
    await endPosted();

    expect((bodies()[0] as { prompt: string }).prompt).toBe("Triage 42 for run-1");
  });

  it("gives the CLI the flag --dangerously-skip-permissions when the permission is bypass", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    launcherUnderTest = new LocalCliLauncher({ root, permission: "bypass" });

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect((bodies()[0] as { argv: string[] }).argv).toContain("--dangerously-skip-permissions");
  });

  it("lists a succeeded visit in ended when the floor answers 500 to the end event of exit 0", async () => {
    installFakeClaude();
    answerWith = 500;

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();
    const ended = await endedAgents();

    expect(ended[0]!.phase).toBe("Succeeded");
  });

  it("gives the CLI the prompt triage/read when the prompt is line_id/node_id placeholders", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const settings = { model: "claude-sonnet-4-6", prompt: "{line_id}/{node_id}", image: "unused" };

    await launcherUnderTest.launch("v1", briefWith({ settings }));
    await endPosted();

    expect((bodies()[0] as { prompt: string }).prompt).toBe("triage/read");
  });

  it("gives the CLI the prompt Run settled-7 when the need run_id is settled-7", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const settings = { model: "claude-sonnet-4-6", prompt: "Run {run_id}", image: "unused" };

    await launcherUnderTest.launch("v1", briefWith({ settings, needs: [{ name: "run_id", kind: "value", value: "settled-7" }] }));
    await endPosted();

    expect((bodies()[0] as { prompt: string }).prompt).toBe("Run settled-7");
  });

  it("posts the refused first line, the second line and the succeeded lifecycle when the floor answers 503 to the first line only", async () => {
    installFakeClaude({ lines: ['{"step":1}', '{"step":2}'] });
    firstAnswerWith = 503;

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();

    expect({ bodies: bodies(), ended: await launcherUnderTest.ended() }).toEqual({ bodies: [{ step: 1 }, { step: 2 }, LIFECYCLE_SUCCEEDED], ended: [] });
  });

  it("posts only the line and lists nothing in ended when a visit is aborted after the CLI exited 0 with its line post held", async () => {
    installFakeClaude({ lines: ['{"step":1}'] });
    firstAnswerDelayMs = 300;

    await launcherUnderTest.launch("v1", briefWith());
    await vi.waitFor(() => {
      if (posts.length === 0) throw new Error("line not received yet");
    });
    await new Promise((passed) => setTimeout(passed, 100));
    await launcherUnderTest.abort("v1");
    await new Promise((passed) => setTimeout(passed, 500));

    expect({ bodies: bodies(), ended: await launcherUnderTest.ended() }).toEqual({ bodies: [{ step: 1 }], ended: [] });
  });

  it("runs claude when the settings have no model", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await launcherUnderTest.launch("v1", briefWith({ settings: { prompt: "Look around", image: "unused" } }));
    await endPosted();

    expect((bodies()[0] as { type: string }).type).toBe("seen");
  });

  it("runs codex when the model is gpt-5-codex", async () => {
    installFakeClaude({ executable: "codex", lines: ['{"type":"codex-ran"}'] });

    await launcherUnderTest.launch("v1", briefWith({ settings: { model: "gpt-5-codex", prompt: "Look around", image: "unused" } }));
    await endPosted();

    expect(bodies()[0]).toEqual({ type: "codex-ran" });
  });

  it("runs the CLI in an existing folder named for the visit under the root", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await launcherUnderTest.launch("v1", briefWith());
    await endPosted();
    const { cwd } = bodies()[0] as { cwd: string };

    expect({ cwd, exists: existsSync(cwd) }).toEqual({ cwd: join(root, "v1"), exists: true });
  });
});
