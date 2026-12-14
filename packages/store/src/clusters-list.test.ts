import { expect, it } from "vitest";
import { FIXED_NOW, describeOnEachStore } from "./store-harness.fixtures.js";

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const needs = { needs: ["clusters" as const] };

describeOnEachStore("ClusterStore.list", (harness) => {
  it("lists east live and west an hour stale and paused, each with its tags, registeredAt and build", async () => {
    const anHourAgo = new Date(FIXED_NOW.getTime() - MINUTES_PER_HOUR * MS_PER_MINUTE);
    const staleClusters = harness.clusters(() => anHourAgo);
    await staleClusters.register("west", ["kind:agent"], { build: "b-west" });
    await staleClusters.pause("west");
    await harness.clusters().register("east", ["kind:agent", "gpu"], { build: "b-east" });

    expect(await harness.clusters().list()).toEqual([
      {
        id: "east",
        tags: ["kind:agent", "gpu"],
        registeredAt: FIXED_NOW,
        lastSeenAt: FIXED_NOW,
        live: true,
        paused: false,
        build: "b-east",
        subsystem: null,
        models: null,
      },
      {
        id: "west",
        tags: ["kind:agent"],
        registeredAt: anHourAgo,
        lastSeenAt: anHourAgo,
        live: false,
        paused: true,
        build: "b-west",
        subsystem: null,
        models: null,
      },
    ]);
  });
}, needs);
