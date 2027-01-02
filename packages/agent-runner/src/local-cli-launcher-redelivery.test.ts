import { existsSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsOf, claiming, dispatchOf, fakeFloor, runLauncherLoop } from "./testing.js";
import { initFailure, isAlive, LIFECYCLE_SUCCEEDED, pause, REPO_URL, repoNeed, useLauncherHarness } from "./local-cli-launcher.fixtures.js";
import { LocalCliLauncher } from "./local-cli-launcher.js";

const SETTLE_MS = 500;

const WITHOUT_AND_WITH_GIT = [
  { workspace: "no git need", needs: (): VisitBrief["needs"] => [] },
  { workspace: "the git need repo", needs: () => repoNeed() },
];

describe("LocalCliLauncher with a visit delivered again", () => {
  const harness = useLauncherHarness();
  const { cliBodies: bodies, installFakeClaude, briefWith, endPosted, launch, abort, stop } = harness;
  let startsLog = "";

  const startedPids = (): number[] => (existsSync(startsLog) ? readFileSync(startsLog, "utf8").trim().split("\n").map(Number) : []);

  const settledPids = async (): Promise<number[]> => {
    await vi.waitFor(() => expect(startedPids()).not.toEqual([]), { timeout: 8000 });
    await pause(SETTLE_MS);

    return startedPids();
  };

  const installCli = (lingerMs: number): void => {
    startsLog = join(harness.tempDir("launcher-starts-"), "pids");
    installFakeClaude({ startsLog, lingerMs });
    harness.checkouts.set(REPO_URL, harness.tempDir("launcher-checkout-"));
  };

  const launcherSawCommandEnd = async (): Promise<void> => {
    await endPosted();
    await stop();
  };

  const launchedTwice = async (needs: VisitBrief["needs"]): Promise<number[]> => {
    installCli(30_000);
    await launch("v1", briefWith({ needs }));
    await settledPids();
    await launch("v1", briefWith({ needs }));

    return settledPids();
  };

  afterEach(async () => {
    startedPids().filter(isAlive).forEach((pid) => process.kill(pid, "SIGKILL"));
    await stop();
  });

  it("leaves the CLI gone when a running visit is aborted", async () => {
    installCli(30_000);
    await launch("v1", briefWith());
    const pids = await settledPids();

    await abort("v1");
    await pause(SETTLE_MS);

    expect(pids.map(isAlive)).toEqual([false]);
  });

  it("starts a second CLI when the visit is delivered again after its command ended", async () => {
    installCli(0);
    await launch("v1", briefWith());
    await launcherSawCommandEnd();

    await launch("v1", briefWith());
    await endPosted(2);

    expect({ started: startedPids().length, posted: bodies() }).toEqual({ started: 2, posted: [LIFECYCLE_SUCCEEDED, LIFECYCLE_SUCCEEDED] });
  });

  it.each([
    { link: "the checkout it was linked to", movesCheckout: false },
    { link: "a checkout that has since moved", movesCheckout: true },
  ])("starts a second CLI in the checkout of today when the visit is delivered again and its link points to $link", async ({ movesCheckout }) => {
    installCli(0);
    await launch("v1", briefWith({ needs: repoNeed() }));
    await launcherSawCommandEnd();
    if (movesCheckout) harness.checkouts.set(REPO_URL, harness.tempDir("launcher-moved-"));

    await launch("v1", briefWith({ needs: repoNeed() }));
    await endPosted(2);

    expect({ linked: readlinkSync(join(harness.root, "v1", "repo")), posted: bodies() }).toEqual({
      linked: harness.checkouts.get(REPO_URL),
      posted: [LIFECYCLE_SUCCEEDED, LIFECYCLE_SUCCEEDED],
    });
  });

  it.each(WITHOUT_AND_WITH_GIT)("starts no CLI and posts nothing when a visit with $workspace is aborted while its launch is preparing", async ({ needs }) => {
    installCli(30_000);
    const launching = launch("v1", briefWith({ needs: needs() }));

    await abort("v1");
    await launching;
    await pause(SETTLE_MS);

    expect({ started: startedPids(), posted: bodies() }).toEqual({ started: [], posted: [] });
  });

  it("starts the CLI when the visit is delivered again after its file need issue answered 404", async () => {
    installCli(0);
    const needs: VisitBrief["needs"] = [{ name: "issue", kind: "file", path: "issue", url: `${harness.floorUrl}/blobs/sha256-issue` }];
    await launch("v1", briefWith({ needs }));
    harness.servedBlobs.set("/blobs/sha256-issue", "{}");

    await launch("v1", briefWith({ needs }));
    await endPosted(2);

    expect({ started: startedPids().length, posted: bodies() }).toEqual({ started: 1, posted: [initFailure("could not fetch file need issue"), LIFECYCLE_SUCCEEDED] });
  });

  it("starts the CLI when the visit is delivered again after a launch that could not make its folder", async () => {
    installCli(0);
    writeFileSync(join(harness.root, "v1"), "in the way");
    const refusal = await launch("v1", briefWith()).then(() => "launched", (error: NodeJS.ErrnoException) => error.code);
    rmSync(join(harness.root, "v1"));

    await launch("v1", briefWith());
    await endPosted();

    expect({ refusal, started: startedPids().length }).toEqual({ refusal: "EEXIST", started: 1 });
  });

  it("rejects both launches with EEXIST when the preparation a second delivery waits for cannot make its folder", async () => {
    installCli(0);
    writeFileSync(join(harness.root, "v1"), "in the way");
    const refusalOf = () => launch("v1", briefWith()).then(() => "launched", (error: NodeJS.ErrnoException) => error.code);

    const refusals = await Promise.all([refusalOf(), refusalOf()]);

    expect(refusals).toEqual(["EEXIST", "EEXIST"]);
  });

  it.each(WITHOUT_AND_WITH_GIT)("starts 1 CLI and posts no init failure when a running visit with $workspace is launched again", async ({ needs }) => {
    const pids = await launchedTwice(needs());

    expect({ started: pids.length, posted: bodies() }).toEqual({ started: 1, posted: [] });
  });

  it.each(WITHOUT_AND_WITH_GIT)("leaves no CLI alive when a visit with $workspace is launched twice and then aborted", async ({ needs }) => {
    const pids = await launchedTwice(needs());

    await abort("v1");
    await pause(SETTLE_MS);

    expect(pids.filter(isAlive)).toEqual([]);
  });

  it.each(WITHOUT_AND_WITH_GIT)("starts 1 CLI and posts no init failure when a visit with $workspace is launched twice at the same moment", async ({ needs }) => {
    installCli(30_000);
    const brief = briefWith({ needs: needs() });

    await Promise.all([launch("v1", brief), launch("v1", brief)]);
    const pids = await settledPids();

    expect({ started: pids.length, posted: bodies() }).toEqual({ started: 1, posted: [] });
  });

  it.each(WITHOUT_AND_WITH_GIT)("acks a dispatch with $workspace that was failed back after its launch and delivered again, with 1 CLI started", async ({ needs }) => {
    installCli(30_000);
    const launcher = new LocalCliLauncher({ root: harness.root, permission: "acceptEdits", gitAndGh: false, checkoutOf: (repoUrl) => harness.checkouts.get(repoUrl) });
    const found: BriefOutcome = { kind: "brief", brief: briefWith({ needs: needs() }) };
    const answers = [async () => found, async () => Promise.reject(new Error("floor unreachable"))];
    const floor = fakeFloor({ claim: claiming([dispatchOf("e1", "v1")]), brief: vi.fn(() => (answers.shift() ?? (async () => found))()) });

    await runLauncherLoop(floor, { launcher });
    await settledPids();
    await runLauncherLoop(floor, { launcher });
    const pids = await settledPids();
    const outcome = { acked: callsOf(floor.ack), failed: callsOf(floor.fail), started: pids.length, posted: bodies() };
    await launcher.stop();

    expect(outcome).toEqual({ acked: [["e1"]], failed: [["e1", "floor unreachable"]], started: 1, posted: [] });
  });
});
