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
        ownToken: false,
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
        ownToken: false,
      },
    ]);
  });

  it("lists north, created and never seen, with lastSeenAt null and not live, and leaves it out of liveVersions", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", ["kind:agent"]);
    await clusters.create("north", ["kind:agent"], "hash-north");

    expect({ listed: await clusters.list(), live: (await clusters.liveVersions()).map(({ id }) => id) }).toEqual({
      listed: [
        { id: "east", tags: ["kind:agent"], registeredAt: FIXED_NOW, lastSeenAt: FIXED_NOW, live: true, paused: false, build: null, subsystem: null, models: null, ownToken: false },
        { id: "north", tags: ["kind:agent"], registeredAt: FIXED_NOW, lastSeenAt: null, live: false, paused: false, build: null, subsystem: null, models: null, ownToken: true },
      ],
      live: ["east"],
    });
  });
  it("keeps east's registeredAt at its first register an hour ago, and its created north's, while a later register moves lastSeenAt", async () => {
    const anHourAgo = new Date(FIXED_NOW.getTime() - MINUTES_PER_HOUR * MS_PER_MINUTE);
    const earlier = harness.clusters(() => anHourAgo);
    await earlier.register("east", ["kind:agent"]);
    await earlier.create("north", ["kind:agent"], "hash-north");
    const clusters = harness.clusters();
    await clusters.register("east", ["kind:agent"]);
    await clusters.register("north", ["kind:agent"]);

    const times = (await clusters.list()).map(({ id, registeredAt, lastSeenAt }) => ({ id, registeredAt, lastSeenAt }));

    expect(times).toEqual([
      { id: "east", registeredAt: anHourAgo, lastSeenAt: FIXED_NOW },
      { id: "north", registeredAt: anHourAgo, lastSeenAt: FIXED_NOW },
    ]);
  });
}, needs);
