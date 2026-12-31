import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const HASH_1 = "hash-1";
const HASH_2 = "hash-2";
const HASH_3 = "hash-3";
const EAST_TAGS = ["kind:agent", "gpu"];
const EAST = { id: "east", tags: EAST_TAGS, registrableTags: EAST_TAGS };
const needs = { needs: ["clusters" as const] };

describeOnEachStore("ClusterStore.rotateToken", (harness) => {
  it("answers false for a cluster id that does not exist and leaves hash-2 answering null", async () => {
    const clusters = harness.clusters();

    const rotated = await clusters.rotateToken("nowhere", HASH_2);

    expect({ rotated, identity: await clusters.byTokenHash(HASH_2) }).toEqual({ rotated: false, identity: null });
  });

  it("keeps hash-1 working beside hash-2 until hash-2 is used, then answers null for hash-1", async () => {
    const clusters = harness.clusters();
    await clusters.create("east", EAST_TAGS, HASH_1);

    const rotated = await clusters.rotateToken("east", HASH_2);
    const previousBefore = await clusters.byTokenHash(HASH_1);
    const newest = await clusters.byTokenHash(HASH_2);
    const previousAfter = await clusters.byTokenHash(HASH_1);

    expect({ rotated, previousBefore, newest, previousAfter }).toEqual({
      rotated: true,
      previousBefore: EAST,
      newest: EAST,
      previousAfter: null,
    });
  });

  it("leaves hash-1 and hash-3 working and hash-2 answering null after two rotations before hash-3 was used", async () => {
    const clusters = harness.clusters();
    await clusters.create("east", EAST_TAGS, HASH_1);
    await clusters.rotateToken("east", HASH_2);
    await clusters.rotateToken("east", HASH_3);

    const inUse = await clusters.byTokenHash(HASH_1);
    const skipped = await clusters.byTokenHash(HASH_2);
    const newest = await clusters.byTokenHash(HASH_3);

    expect({ inUse, skipped, newest }).toEqual({ inUse: EAST, skipped: null, newest: EAST });
  });

  it("answers null for hash-1 at once when rotating to hash-2 with revokePrevious", async () => {
    const clusters = harness.clusters();
    await clusters.create("east", EAST_TAGS, HASH_1);

    await clusters.rotateToken("east", HASH_2, { revokePrevious: true });
    const revoked = await clusters.byTokenHash(HASH_1);
    const newest = await clusters.byTokenHash(HASH_2);

    expect({ revoked, newest }).toEqual({ revoked: null, newest: EAST });
  });

  it("gives east, registered with no token, its first token limited to its tags", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", EAST_TAGS);

    const rotated = await clusters.rotateToken("east", HASH_1);

    expect({ rotated, identity: await clusters.byTokenHash(HASH_1) }).toEqual({ rotated: true, identity: EAST });
  });

  it("lists ownToken true for a created cluster and false for one that only registered", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", EAST_TAGS);
    await clusters.create("north", EAST_TAGS, HASH_1);

    const listed = (await clusters.list()).map(({ id, ownToken }) => [id, ownToken]);

    expect(listed).toEqual([["east", false], ["north", true]]);
  });

  it("lists ownToken true for east once it was rotated to its first token", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", EAST_TAGS);
    await clusters.rotateToken("east", HASH_1);

    const listed = (await clusters.list()).map(({ id, ownToken }) => [id, ownToken]);

    expect(listed).toEqual([["east", true]]);
  });
}, needs);
