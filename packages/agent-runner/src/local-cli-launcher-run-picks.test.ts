import { readdirSync } from "node:fs";
import { readlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LocalCliLauncher, type LocalCliLauncherOptions, type RunPicks } from "./local-cli-launcher.js";
import { initFailure, pause, REPO_URL, repoNeed, useLauncherHarness } from "./local-cli-launcher.fixtures.js";

interface Seen {
  argv: string[];
  cwd: string;
}

const MODEL_FLAGS = ["--print", "--verbose", "--output-format", "stream-json", "--setting-sources", "project", "--model", "claude-sonnet-4-6"];
const ACCEPT_EDITS = ["--permission-mode", "acceptEdits"];
const GIT_AND_GH = ["--allowedTools", "Bash(git:*)", "--allowedTools", "Bash(gh:*)"];

describe("LocalCliLauncher with picks of a run", () => {
  const harness = useLauncherHarness();
  const { installFakeClaude, briefWith, tempDir, endPosted } = harness;

  const launcherWith = (options: Partial<LocalCliLauncherOptions>): LocalCliLauncher =>
    new LocalCliLauncher({ root: harness.root, permission: "acceptEdits", gitAndGh: false, checkoutOf: () => undefined, ...options });

  const picksWith = (overrides: Partial<RunPicks>): RunPicks => ({ root: tempDir("run-picks-root-"), permission: "acceptEdits", gitAndGh: false, checkoutOf: () => undefined, ...overrides });

  const knowing = (picksByRun: Record<string, RunPicks>) => (runId: string): RunPicks | undefined => picksByRun[runId];

  const seenBy = (visitId: string): Seen | undefined => {
    const seen = harness.posts.find(({ visitId: posted, body }) => posted === visitId && (body as { type?: string }).type === "seen");

    return seen?.body as Seen | undefined;
  };

  const flagsOf = (visitId: string): string[] | undefined => {
    const argv = seenBy(visitId)?.argv;

    return argv?.slice(0, argv.indexOf("--"));
  };

  const linkOf = (file: string): Promise<string | undefined> => readlink(file).catch(() => undefined);

  it("works under its own root with its own flags and links its own checkout when picksOfRun knows only run-a", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const ownCheckout = tempDir("own-checkout-");
    const pickedRoot = tempDir("picked-root-");
    const picksOfRun = knowing({ "run-a": picksWith({ root: pickedRoot, permission: "bypass", checkoutOf: () => tempDir("picked-checkout-") }) });
    const launcher = launcherWith({ gitAndGh: true, checkoutOf: () => ownCheckout, picksOfRun });

    await launcher.launch("b1", briefWith({ visitId: "b1", runId: "run-b", needs: repoNeed() }));
    await endPosted();

    expect({ cwd: seenBy("b1")?.cwd, flags: flagsOf("b1"), linkedTo: await linkOf(join(harness.root, "b1", "repo")), pickedRootEntries: readdirSync(pickedRoot) }).toEqual({
      cwd: join(harness.root, "b1"),
      flags: [...MODEL_FLAGS, ...ACCEPT_EDITS, ...GIT_AND_GH, "--add-dir", ownCheckout],
      linkedTo: ownCheckout,
      pickedRootEntries: [],
    });
  });

  it("posts only the init failure git need repo has no local checkout for https://github.com/acme/app when run-b has no picks though run-a picks hold one", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const picksOfRun = knowing({ "run-a": picksWith({ checkoutOf: () => tempDir("picked-checkout-") }) });
    const launcher = launcherWith({ picksOfRun });

    await launcher.launch("b1", briefWith({ visitId: "b1", runId: "run-b", needs: repoNeed() }));
    await endPosted();

    expect(harness.bodies()).toEqual([initFailure(`git need repo has no local checkout for ${REPO_URL}`)]);
  });

  it("gives run-b the flags --permission-mode acceptEdits when picksOfRun holds permission bypass for run-a only", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const launcher = launcherWith({ picksOfRun: knowing({ "run-a": picksWith({ permission: "bypass" }) }) });

    await launcher.launch("b1", briefWith({ visitId: "b1", runId: "run-b" }));
    await endPosted();

    expect(flagsOf("b1")).toEqual([...MODEL_FLAGS, ...ACCEPT_EDITS]);
  });

  it("rejects with the error picks registry broke and makes no folder and starts no CLI when picksOfRun throws for run-a", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const pickedRoot = tempDir("picked-root-");

    const picksOfRun = (): RunPicks => {
      throw new Error("picks registry broke");
    };

    const launcher = launcherWith({ picksOfRun });

    const outcome = await launcher.launch("a1", briefWith({ visitId: "a1", runId: "run-a" })).then(
      () => "resolved",
      (error: unknown) => (error as Error).message,
    );
    await pause(300);

    expect({ outcome, ownRootEntries: readdirSync(harness.root), pickedRootEntries: readdirSync(pickedRoot), posts: harness.posts }).toEqual({
      outcome: "picks registry broke",
      ownRootEntries: [],
      pickedRootEntries: [],
      posts: [],
    });
  });

  it("works under the root of run-a with its flags and links its checkout when picksOfRun holds acceptEdits, git and gh for run-a", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const pickedRoot = tempDir("picked-root-");
    const pickedCheckout = tempDir("picked-checkout-");
    const picksOfRun = knowing({ "run-a": picksWith({ root: pickedRoot, permission: "acceptEdits", gitAndGh: true, checkoutOf: () => pickedCheckout }) });
    const launcher = launcherWith({ permission: "bypass", gitAndGh: false, picksOfRun });

    await launcher.launch("a1", briefWith({ visitId: "a1", runId: "run-a", needs: repoNeed() }));
    await endPosted();

    expect({ cwd: seenBy("a1")?.cwd, flags: flagsOf("a1"), linkedTo: await linkOf(join(pickedRoot, "a1", "repo")), ownRootEntries: readdirSync(harness.root), pickedRootEntries: readdirSync(pickedRoot) }).toEqual({
      cwd: join(pickedRoot, "a1"),
      flags: [...MODEL_FLAGS, ...ACCEPT_EDITS, ...GIT_AND_GH, "--add-dir", pickedCheckout],
      linkedTo: pickedCheckout,
      ownRootEntries: [],
      pickedRootEntries: ["a1"],
    });
  });

  it("links each visit to the checkout of its own run when run-a and run-b hold different checkouts of https://github.com/acme/app", async () => {
    installFakeClaude({ printsWhatItSaw: true });
    const [rootA, rootB, checkoutA, checkoutB] = ["root-a-", "root-b-", "checkout-a-", "checkout-b-"].map(tempDir);
    const picksOfRun = knowing({
      "run-a": picksWith({ root: rootA, checkoutOf: () => checkoutA }),
      "run-b": picksWith({ root: rootB, checkoutOf: () => checkoutB }),
    });
    const launcher = launcherWith({ picksOfRun });

    await Promise.all([
      launcher.launch("a1", briefWith({ visitId: "a1", runId: "run-a", needs: repoNeed() })),
      launcher.launch("b1", briefWith({ visitId: "b1", runId: "run-b", needs: repoNeed() })),
    ]);
    await endPosted(2);

    expect({ runA: await linkOf(join(rootA, "a1", "repo")), runB: await linkOf(join(rootB, "b1", "repo")) }).toEqual({ runA: checkoutA, runB: checkoutB });
  });

  const answeredHereWrite1 = (): { pickedRoot: string; launcher: LocalCliLauncher } => {
    installFakeClaude({ printsWhatItSaw: true });
    const pickedRoot = tempDir("picked-root-");
    const picksOfRun = knowing({ "run-a": picksWith({ root: pickedRoot, answeredHere: { nodeId: "write", iteration: 1 } }) });
    const launcher = launcherWith({ picksOfRun });

    return { pickedRoot, launcher };
  };

  it("starts no agent and makes no visit folder for write iteration 1 when its run picks answeredHere write iteration 1", async () => {
    const { pickedRoot, launcher } = answeredHereWrite1();

    await launcher.launch("a1", briefWith({ visitId: "a1", runId: "run-a", nodeId: "write", iteration: 1 }));
    await pause(300);

    expect({ pickedRootEntries: readdirSync(pickedRoot), posts: harness.bodies() }).toEqual({ pickedRootEntries: [], posts: [] });
  });

  it("launches write iteration 2 when its run picks answeredHere write iteration 1", async () => {
    const { pickedRoot, launcher } = answeredHereWrite1();

    await launcher.launch("a2", briefWith({ visitId: "a2", runId: "run-a", nodeId: "write", iteration: 2 }));
    await endPosted();

    expect(readdirSync(pickedRoot)).toEqual(["a2"]);
  });

  it("launches read when its run picks answeredHere write iteration 1", async () => {
    const { pickedRoot, launcher } = answeredHereWrite1();

    await launcher.launch("a1", briefWith({ visitId: "a1", runId: "run-a", nodeId: "read", iteration: 1 }));
    await endPosted();

    expect(readdirSync(pickedRoot)).toEqual(["a1"]);
  });
});
