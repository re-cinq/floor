import { beforeEach, describe, expect, it } from "vitest";
import { ClusterStore, type ClusterRegistry } from "./clusters.js";
import { createMemoryStores } from "./memory-stores.js";
import { describeOnPostgres, setupTestPool } from "./pg-test-pool.js";
import { describeOnEachStore, FIXED_NOW } from "./store-harness.fixtures.js";

const HELD = ["kind:agent", "team:blue"];
const NARROWED = ["kind:agent"];
const WIDENED = ["kind:agent", "team:red"];
const TOKEN_HASH = "hash-east";
const needs = { needs: ["clusters" as const] };

async function registrableAfterOwnToken(clusters: ClusterRegistry, tags: string[]): Promise<string[] | undefined> {
  await clusters.register("east", tags, { byOwnToken: true });

  return registrableOfEast(clusters);
}

async function registrableAfterServiceToken(clusters: ClusterRegistry, tags: string[]): Promise<string[] | undefined> {
  await clusters.register("east", tags);

  return registrableOfEast(clusters);
}

async function registrableOfEast(clusters: ClusterRegistry): Promise<string[] | undefined> {
  return (await clusters.byTokenHash(TOKEN_HASH))?.registrableTags;
}

describeOnEachStore("the tags cluster east may register", (harness) => {
  beforeEach(async () => {
    await harness.clusters().create("east", HELD, TOKEN_HASH);
  });

  it("keeps team:blue after its own token registers kind:agent alone", async () => {
    expect(await registrableAfterOwnToken(harness.clusters(), NARROWED)).toEqual(HELD);
  });

  it("leaves out team:red after its own token registers it", async () => {
    expect(await registrableAfterOwnToken(harness.clusters(), WIDENED)).toEqual(HELD);
  });

  it("adds team:red after a service token registers it", async () => {
    expect(await registrableAfterServiceToken(harness.clusters(), WIDENED)).toEqual([...HELD, "team:red"]);
  });
}, needs);

describeOnPostgres("cluster east stored with no registrable tags on postgres", () => {
  const pool = setupTestPool();
  const clusters = () => new ClusterStore({ pool: pool(), now: () => FIXED_NOW });

  beforeEach(async () => {
    await pool().query("truncate events, definitions, clusters restart identity cascade");
    await clusters().create("east", HELD, TOKEN_HASH);
    await pool().query("update clusters set registrable_tags = null where id = 'east'");
  });

  it("may register kind:agent and team:blue, the tags it was registered with, after its own token registers kind:agent alone", async () => {
    expect(await registrableAfterOwnToken(clusters(), NARROWED)).toEqual(HELD);
  });
});

describe("cluster east restored with no registrable tags in memory", () => {
  it("may register kind:agent and team:blue, the tags it was registered with, after its own token registers kind:agent alone", async () => {
    const stores = createMemoryStores({ now: () => FIXED_NOW });
    await stores.clusters().create("east", HELD, TOKEN_HASH);
    const { clusters } = stores.state.clusters;
    delete clusters[0]!.registrableTags;

    expect(await registrableAfterOwnToken(stores.clusters(), NARROWED)).toEqual(HELD);
  });
});
