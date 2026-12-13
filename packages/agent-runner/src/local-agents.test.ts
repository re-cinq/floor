import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { FloorEventView, VisitBrief } from "@re-cinq/floor-contracts";
import { describe, expect, it, vi } from "vitest";
import { runLocalAgents, type LocalAgentsDeps } from "./local-agents.js";
import type { LocalAgentsSettings } from "./local-agents-settings.js";
import { GEMINI_SETTINGS, initFailure, isAlive, LIFECYCLE_SUCCEEDED, pause, REPO_URL, repoNeed, useLauncherHarness } from "./local-cli-launcher.fixtures.js";
import { callsOf, dispatchOf, fakeFloor, recordingLauncher, type FakeFloor } from "./testing.js";

describe("runLocalAgents", () => {
  const harness = useLauncherHarness();
  const { cliBodies: bodies, briefWith, endPosted, installFakeClaude, pidOf } = harness;

  const settingsWith = (overrides: Partial<LocalAgentsSettings> = {}): LocalAgentsSettings => ({
    floorUrl: harness.floorUrl,
    token: "cluster-token",
    clusterId: "local",
    root: harness.root,
    permission: "acceptEdits",
    gitAndGh: false,
    checkouts: {},
    ...overrides,
  });

  const floorDispatching = (brief: VisitBrief): FakeFloor =>
    fakeFloor({
      claim: vi.fn().mockResolvedValueOnce([dispatchOf("e1", brief.visitId)] as FloorEventView[]).mockResolvedValue([] as FloorEventView[]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief } as BriefOutcome)),
    });

  const postedVisits = (): string[] => [...new Set(harness.posts.map(({ visitId }) => visitId))];

  const oneTick = () => {
    let ticked = false;

    return { running: () => !ticked, sleep: () => Promise.resolve(void (ticked = true)) };
  };

  const runUntil = (done: () => boolean) => ({ running: () => !done(), sleep: () => pause(10) });

  const runOnce = (floor: FakeFloor, settings = settingsWith()): Promise<void> =>
    runLocalAgents({ floor: floor.client, settings, ...oneTick() });

  const runUntilEnded = async (floor: FakeFloor, settings = settingsWith()): Promise<void> => {
    let isEnded = false;
    void endPosted().then(() => void (isEnded = true));

    await runLocalAgents({ floor: floor.client, settings, ...runUntil(() => isEnded) });
  };

  const waitUntilGone = async (pid: number): Promise<void> => {
    for (let attempt = 0; attempt < 100 && isAlive(pid); attempt++) await pause(10);
  };

  it("leaves the CLI of v1 gone and posts nothing when the loop stops while it lingers", async () => {
    installFakeClaude({ lingerMs: 3000, savesPid: true });
    let isStarted = false;
    void pidOf("v1").then(() => void (isStarted = true));

    await runLocalAgents({ floor: floorDispatching(briefWith()).client, settings: settingsWith(), ...runUntil(() => isStarted) });
    const pid = await pidOf("v1");
    await waitUntilGone(pid);

    expect({ isAlive: isAlive(pid), posted: bodies() }).toEqual({ isAlive: false, posted: [] });
  });

  it("rejects with sleep broke and leaves the CLI of v1 gone when the loop rejects while it lingers", async () => {
    installFakeClaude({ lingerMs: 3000, savesPid: true });

    const sleepBreaksOnceStarted = async (): Promise<void> => {
      await pidOf("v1");

      throw new Error("sleep broke");
    };

    const outcome = await runLocalAgents({ floor: floorDispatching(briefWith()).client, settings: settingsWith(), sleep: sleepBreaksOnceStarted }).then(
      () => "resolved",
      (error: unknown) => (error as Error).message,
    );
    const pid = await pidOf("v1");
    await waitUntilGone(pid);

    expect({ outcome, isAlive: isAlive(pid) }).toEqual({ outcome: "sleep broke", isAlive: false });
  });

  it("fails v1 on the floor with its own token and warns as [local-agents] when its end event was refused", async () => {
    installFakeClaude();
    harness.firstAnswerWith = 503;
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    try {
      await runLocalAgents({
        floor: floorDispatching(briefWith()).client,
        settings: settingsWith(),
        timings: { endedGraceMs: 0, endedCheckMs: 0 },
        ...runUntil(() => harness.posts.length > 1),
      });

      expect({ failPost: harness.posts.at(-1), warnings: callsOf(warned) }).toEqual({
        failPost: {
          visitId: "v1",
          authorization: "Bearer visit-token-abc",
          body: { kind: "lifecycle", phase: "agent", status: "failed", reason: "the agent ended (Succeeded) and its report never arrived" },
        },
        warnings: [["[local-agents] visit v1: its agent ended (Succeeded) and never reported; failed it"]],
      });
    } finally {
      warned.mockRestore();
    }
  });

  it("posts the init failure git need repo has no local checkout for https://github.com/acme/app when settings.checkouts is empty", async () => {
    installFakeClaude();

    await runOnce(floorDispatching(briefWith({ needs: repoNeed() })));
    await endPosted();

    expect(bodies()).toEqual([initFailure(`git need repo has no local checkout for ${REPO_URL}`)]);
  });

  it("registers cluster local with tags kind:agent and cluster:local, and claims with the same tags", async () => {
    const floor = fakeFloor();
    const tags = ["kind:agent", "cluster:local"];

    await runOnce(floor);

    expect({ registered: callsOf(floor.register), claimed: callsOf(floor.claim) }).toEqual({
      registered: [["local", { tags, build: "dev", subsystem: null, models: null }]],
      claimed: [[{ tags, limit: 10 }, "local"]],
    });
  });

  it("runs the CLI of the claimed dispatch for v1 in the folder root/v1 and sends its JSON line to the sink", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await runUntilEnded(floorDispatching(briefWith()));

    expect({ first: bodies()[0], last: bodies().at(-1), sinkVisits: postedVisits() }).toEqual({
      first: expect.objectContaining({ type: "seen", cwd: join(harness.root, "v1") }) as object,
      last: LIFECYCLE_SUCCEEDED,
      sinkVisits: ["v1"],
    });
  });

  it("runs the CLI of v1 in the folder pickedRoot/v1 when picksOfRun holds picks with that root for run-1", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const pickedRoot = harness.tempDir("local-agents-picked-root-");
    const picksOfRun = (runId: string) => (runId === "run-1" ? { root: pickedRoot, permission: "acceptEdits" as const, gitAndGh: false, checkoutOf: () => undefined } : undefined);
    let isEnded = false;
    void endPosted().then(() => void (isEnded = true));

    await runLocalAgents({ floor: floorDispatching(briefWith()).client, settings: settingsWith(), picksOfRun, ...runUntil(() => isEnded) });

    expect((bodies()[0] as { cwd: string }).cwd).toEqual(join(pickedRoot, "v1"));
  });

  it("lets the CLI read repo/README.md through the link when settings.checkouts holds https://github.com/acme/app", async () => {
    const checkout = harness.tempDir("local-agents-checkout-");
    writeFileSync(join(checkout, "README.md"), "# App");
    installFakeClaude({ printsWhatItSaw: true, reads: ["repo/README.md"] });

    await runUntilEnded(floorDispatching(briefWith({ needs: repoNeed() })), settingsWith({ checkouts: { [REPO_URL]: checkout } }));

    expect((bodies()[0] as { files: object }).files).toEqual({ "repo/README.md": "# App" });
  });

  it("gives the CLI the flag --dangerously-skip-permissions when settings.permission is bypass", async () => {
    installFakeClaude({ printsWhatItSaw: true });

    await runUntilEnded(floorDispatching(briefWith()), settingsWith({ permission: "bypass" }));

    expect((bodies()[0] as { argv: string[] }).argv).toContain("--dangerously-skip-permissions");
  });

  it("launches v1 on the gemini launcher and runs no local CLI when launchers holds gemini and the model is gemini-2.5-pro", async () => {
    installFakeClaude();
    const geminiLauncher = recordingLauncher("recording gemini");

    await runLocalAgents({
      floor: floorDispatching(briefWith({ settings: GEMINI_SETTINGS })).client,
      settings: settingsWith(),
      launchers: { gemini: geminiLauncher },
      ...oneTick(),
    });

    expect({ launched: geminiLauncher.launched, cliPosts: bodies() }).toEqual({ launched: ["v1"], cliPosts: [] });
  });

  it("rejects with no vendor llama and registers and claims nothing when launchers holds llama", async () => {
    const floor = fakeFloor();

    const outcome = await runLocalAgents({
      floor: floor.client,
      settings: settingsWith(),
      launchers: { llama: recordingLauncher("recorder") } as unknown as LocalAgentsDeps["launchers"],
      ...oneTick(),
    }).then(
      () => "resolved",
      (error: unknown) => (error as Error).message,
    );

    expect({ outcome, registered: callsOf(floor.register), claimed: callsOf(floor.claim) }).toEqual({
      outcome: "no vendor llama: vendors are claude, codex, exec, gemini, opencode",
      registered: [],
      claimed: [],
    });
  });

  it("logs [local-agents] alive, idle, claimed nothing when the floor has nothing to claim", async () => {
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);

    try {
      await runOnce(fakeFloor());

      expect(callsOf(logged)).toEqual([["[local-agents] alive, idle, claimed nothing"]]);
    } finally {
      logged.mockRestore();
    }
  });
});
