import { expect, it } from "vitest";
import { CLUSTER_LIVE_MINUTES } from "./agent-presence.js";
import type { ClusterRegistry } from "./clusters.js";
import { FIXED_NOW, describeOnEachStore } from "./store-harness.fixtures.js";

const MS_PER_MINUTE = 60_000;
const needs = { needs: ["clusters" as const] };

function seenAgo(milliseconds: number): () => Date {
  return () => new Date(FIXED_NOW.getTime() - milliseconds);
}

async function pausedPairs(clusters: ClusterRegistry): Promise<[string, boolean][]> {
  return (await clusters.liveVersions()).map(({ id, paused }): [string, boolean] => [id, paused]);
}

describeOnEachStore("ClusterStore.pause and resume", (harness) => {
  it("reports east paused, keeps it paused across a register, and reports it resumed after resume", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.register("west", []);

    const found = await clusters.pause("east");
    await clusters.register("east", []);
    const whilePaused = await pausedPairs(clusters);
    await clusters.resume("east");
    const afterResume = await pausedPairs(clusters);

    expect({ found, whilePaused, afterResume }).toEqual({
      found: true,
      whilePaused: [["east", true], ["west", false]],
      afterResume: [["east", false], ["west", false]],
    });
  });

  it("answers false for a cluster id that never registered", async () => {
    expect(await harness.clusters().pause("nowhere")).toBe(false);
  });

  it("answers false when resuming a cluster id that never registered", async () => {
    expect(await harness.clusters().resume("nowhere")).toBe(false);
  });

  it("answers whether a cluster is paused, even past the live window, and false when it never registered", async () => {
    const stale = seenAgo(CLUSTER_LIVE_MINUTES * MS_PER_MINUTE + 1);
    await harness.clusters(stale).register("east", []);
    await harness.clusters(stale).pause("east");
    const clusters = harness.clusters();

    const whilePaused = await clusters.isPaused("east");
    const resumed = await clusters.resume("east");
    const afterResume = await clusters.isPaused("east");
    const unknown = await clusters.isPaused("nowhere");

    expect({ whilePaused, resumed, afterResume, unknown }).toEqual({
      whilePaused: true,
      resumed: true,
      afterResume: false,
      unknown: false,
    });
  });
}, needs);
