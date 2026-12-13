import { expect, it } from "vitest";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import type { ModelCatalogStatus, SubsystemVersions } from "@re-cinq/floor-contracts";
import { CLUSTER_LIVE_MINUTES } from "./agent-presence.js";
import { AGENT_DEFINITION_CHANGED } from "./clusters.js";
import { FIXED_NOW, describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

type ClusterStores = StoreHarnessWith<"clusters" | "definitions">;

const reviewer = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change." } };
const reviewerReworded = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change, carefully." } };
const SUBSYSTEM = { version: "0.19.0", clis: { claude: "2.1.311", codex: "0.167.1", gemini: "0.62.0", opencode: "1.2.0" } };
const MS_PER_MINUTE = 60_000;

function seenAgo(milliseconds: number): () => Date {
  return () => new Date(FIXED_NOW.getTime() - milliseconds);
}

async function drainChanged(harness: ClusterStores): Promise<Array<{ tags: string[]; payload: unknown }>> {
  const events = harness.events();
  const claimed = await events.claim({ names: [AGENT_DEFINITION_CHANGED], tags: ["cluster:east", "cluster:west"], limit: 50, claimedBy: "test" });

  await Promise.all(claimed.map((event) => events.ack(event.id)));

  return claimed.map(({ tags, payload }) => ({ tags, payload }));
}

async function latestReviewer(harness: ClusterStores): Promise<{ hash?: string; createdBy?: string | null }> {
  const latest = await harness.definitions().latest("agent_definition", "reviewer");

  return { hash: latest?.hash, createdBy: latest?.createdBy };
}

async function eastEditsReviewerInKube(harness: ClusterStores): Promise<{ hash: string; adopted: boolean }> {
  const clusters = harness.clusters();

  await clusters.register("east", []);
  await clusters.register("west", []);
  await clusters.putAgentDefinition("reviewer", reviewer);
  await drainChanged(harness);

  return clusters.recordHolding("east", "reviewer", reviewerReworded);
}

function catalogListing(model: string): ModelCatalogStatus {
  return { refreshedAt: "2026-11-28T09:00:00Z", vendors: [{ vendor: "claude", provider: "anthropic", secretRefs: [], error: "", models: [{ id: model, displayName: model }] }] };
}

const needs = { needs: ["clusters" as const, "definitions" as const] };

describeOnEachStore("ClusterStore.putAgentDefinition",(harness) => {
  it("writes one agent_definition.changed event per registered cluster, tagged with that cluster", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", ["kind:agent"]);
    await clusters.register("west", ["kind:agent"]);
    const { hash } = await clusters.putAgentDefinition("reviewer", reviewer);

    expect(await drainChanged(harness)).toEqual([
      { tags: ["cluster:east"], payload: { id: "reviewer", hash } },
      { tags: ["cluster:west"], payload: { id: "reviewer", hash } },
    ]);
  });

  it("writes no event when the same body is put again", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.putAgentDefinition("reviewer", reviewer);
    await drainChanged(harness);
    await clusters.putAgentDefinition("reviewer", reviewer);

    expect(await drainChanged(harness)).toEqual([]);
  });

  it("writes an event again when an older body is put back as the latest", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    const first = await clusters.putAgentDefinition("reviewer", reviewer);
    await clusters.putAgentDefinition("reviewer", reviewerReworded);
    await drainChanged(harness);
    await clusters.putAgentDefinition("reviewer", reviewer);

    expect(await drainChanged(harness)).toEqual([{ tags: ["cluster:east"], payload: { id: "reviewer", hash: first.hash } }]);
  });

  it("writes no event when no cluster is registered", async () => {
    await harness.clusters().putAgentDefinition("reviewer", reviewer);

    expect(await drainChanged(harness)).toEqual([]);
  });
}, needs);

describeOnEachStore("ClusterStore.register", (harness) => {
  it("queues the latest version of every agent definition the new cluster does not hold", async () => {
    const { hash } = await harness.clusters().putAgentDefinition("reviewer", reviewer);
    await harness.clusters().register("east", ["kind:agent"]);

    expect(await drainChanged(harness)).toEqual([{ tags: ["cluster:east"], payload: { id: "reviewer", hash } }]);
  });

  it("queues nothing for a cluster that already holds the latest version", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.putAgentDefinition("reviewer", reviewer);
    await clusters.recordHolding("east", "reviewer", reviewer);
    await drainChanged(harness);
    await clusters.register("east", []);

    expect(await drainChanged(harness)).toEqual([]);
  });

  it("queues the latest version once when the cluster registers again before claiming it", async () => {
    const { hash } = await harness.clusters().putAgentDefinition("reviewer", reviewer);
    await harness.clusters().register("east", []);
    await harness.clusters().register("east", []);

    expect(await drainChanged(harness)).toEqual([{ tags: ["cluster:east"], payload: { id: "reviewer", hash } }]);
  });
}, needs);

describeOnEachStore("ClusterStore.create", (harness) => {
  it("refuses an id that exists", async () => {
    await harness.clusters().create("east", ["kind:agent"], "hash-east");

    expect(await harness.clusters().create("east", ["kind:agent"], "hash-other")).toBe(false);
  });

  it("finds the cluster a token hash names, with the tags it was created with", async () => {
    await harness.clusters().create("east", ["kind:agent"], "hash-east");

    expect(await harness.clusters().byTokenHash("hash-east")).toEqual({ id: "east", tags: ["kind:agent"] });
  });

  it("finds nobody for a hash no cluster holds", async () => {
    await harness.clusters().create("east", ["kind:agent"], "hash-east");

    expect(await harness.clusters().byTokenHash("hash-other")).toBeNull();
  });

  it("keeps the token hash when the cluster registers", async () => {
    await harness.clusters().create("east", ["kind:agent"], "hash-east");
    await harness.clusters().register("east", ["kind:agent"]);

    expect(await harness.clusters().byTokenHash("hash-east")).toEqual({ id: "east", tags: ["kind:agent"] });
  });
}, needs);

describeOnEachStore("ClusterStore.liveVersions", (harness) => {
  it("lists east with build abc123 and subsystem 0.19.0 after it registers them", async () => {
    await harness.clusters().register("east", [], { build: "abc123", subsystem: SUBSYSTEM });

    expect(await harness.clusters().liveVersions()).toEqual([{ id: "east", build: "abc123", subsystem: SUBSYSTEM, models: null, lastSeenAt: FIXED_NOW }]);
  });

  const unordered: { field: "subsystem" | "models"; running: { subsystem: SubsystemVersions } | { models: ModelCatalogStatus }; listed: string }[] = [
    {
      field: "subsystem",
      running: { subsystem: { version: "0.19.0", clis: { opencode: "1.2.0", gemini: "0.62.0", claude: "2.1.311" } } },
      listed: '{"clis":{"claude":"2.1.311","gemini":"0.62.0","opencode":"1.2.0"},"version":"0.19.0"}',
    },
    {
      field: "models",
      running: {
        models: {
          refreshedAt: "2026-11-28T09:00:00Z",
          vendors: [{ secretRefs: ["key"], provider: "anthropic", vendor: "claude", models: [{ displayName: "Haiku", id: "claude-haiku-4-5" }], error: "" }],
        },
      },
      listed:
        '{"vendors":[{"error":"","models":[{"id":"claude-haiku-4-5","displayName":"Haiku"}],"vendor":"claude","provider":"anthropic","secretRefs":["key"]}],"refreshedAt":"2026-11-28T09:00:00Z"}',
    },
  ];

  it.each(unordered)("lists the registered $field with its keys in jsonb order", async ({ field, running, listed }) => {
    await harness.clusters().register("east", [], running);

    const [row] = await harness.clusters().liveVersions();

    expect(JSON.stringify(row[field])).toBe(listed);
  });

  it("lists null build and subsystem for a cluster agent that sent neither", async () => {
    await harness.clusters().register("east", []);

    expect(await harness.clusters().liveVersions()).toEqual([{ id: "east", build: null, subsystem: null, models: null, lastSeenAt: FIXED_NOW }]);
  });

  it("leaves out a cluster last seen six minutes ago", async () => {
    await harness.clusters(seenAgo(6 * MS_PER_MINUTE)).register("west", []);
    await harness.clusters().register("east", []);

    expect((await harness.clusters().liveVersions()).map((cluster) => cluster.id)).toEqual(["east"]);
  });

  it("lists a cluster last seen exactly the live window ago", async () => {
    await harness.clusters(seenAgo(CLUSTER_LIVE_MINUTES * MS_PER_MINUTE)).register("west", []);

    expect((await harness.clusters().liveVersions()).map((cluster) => cluster.id)).toEqual(["west"]);
  });

  it("leaves out a cluster last seen one millisecond past the live window", async () => {
    await harness.clusters(seenAgo(CLUSTER_LIVE_MINUTES * MS_PER_MINUTE + 1)).register("west", []);

    expect(await harness.clusters().liveVersions()).toEqual([]);
  });

  it("lists nothing when no cluster registered", async () => {
    expect(await harness.clusters().liveVersions()).toEqual([]);
  });

  it("lists east's model catalog refreshed 2026-11-28T09:00:00Z after it registers one", async () => {
    const models = catalogListing("claude-haiku-4-5");
    await harness.clusters().register("east", [], { build: "abc123", subsystem: null, models });

    expect(await harness.clusters().liveVersions()).toMatchObject([{ id: "east", models }]);
  });
}, needs);

describeOnEachStore("ClusterStore.recordHolding", (harness) => {
  it("records the hash a cluster read back for the latest version, and adopts nothing", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    const { hash } = await clusters.putAgentDefinition("reviewer", reviewer);
    const recorded = await clusters.recordHolding("east", "reviewer", reviewer);

    expect(recorded).toEqual({ hash, adopted: false });
  });

  it("answers adopted for a body edited in kube that the floor never stored", async () => {
    expect(await eastEditsReviewerInKube(harness)).toEqual({ hash: definitionHash(reviewerReworded), adopted: true });
  });

  it("makes a body edited in east's kube the newest version, created by cluster:east", async () => {
    await eastEditsReviewerInKube(harness);

    expect(await latestReviewer(harness)).toEqual({ hash: definitionHash(reviewerReworded), createdBy: "cluster:east" });
  });

  it("sends a body edited in east's kube to both clusters", async () => {
    await eastEditsReviewerInKube(harness);

    expect((await drainChanged(harness)).map((event) => event.tags)).toEqual([["cluster:east"], ["cluster:west"]]);
  });

  it("does not adopt an older version a lagging cluster still holds", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.putAgentDefinition("reviewer", reviewer);
    const second = await clusters.putAgentDefinition("reviewer", reviewerReworded);
    const recorded = await clusters.recordHolding("east", "reviewer", reviewer);

    expect({ adopted: recorded.adopted, latest: (await latestReviewer(harness)).hash }).toEqual({ adopted: false, latest: second.hash });
  });

  it("keeps one holding per cluster and definition: the second body replaces the first", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.recordHolding("east", "reviewer", reviewer);
    await clusters.recordHolding("east", "reviewer", reviewerReworded);

    expect(await clusters.holdings("reviewer")).toEqual([{ clusterId: "east", hash: definitionHash(reviewerReworded), body: reviewerReworded, appliedAt: FIXED_NOW }]);
  });

  it("lists holdings by cluster id: east before west, whichever recorded first", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.register("west", []);
    await clusters.recordHolding("west", "reviewer", reviewer);
    await clusters.recordHolding("east", "reviewer", reviewer);

    expect((await clusters.holdings("reviewer")).map((holding) => holding.clusterId)).toEqual(["east", "west"]);
  });

  it("refuses a holding from a cluster that never registered, and stores nothing", async () => {
    const clusters = harness.clusters();
    const outcome = await clusters.recordHolding("ghost", "reviewer", reviewer).then(() => "recorded", () => "refused");

    expect({ outcome, holdings: await clusters.holdings("reviewer"), latest: await latestReviewer(harness) }).toEqual({ outcome: "refused", holdings: [], latest: { hash: undefined, createdBy: undefined } });
  });
}, needs);

describeOnEachStore("ClusterStore.presence", (harness) => {
  it("answers some for reviewer while west still holds the older version", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.register("west", []);
    await clusters.putAgentDefinition("reviewer", reviewer);
    await clusters.recordHolding("west", "reviewer", reviewer);
    const { hash } = await clusters.putAgentDefinition("reviewer", reviewerReworded);
    await clusters.recordHolding("east", "reviewer", reviewerReworded);

    expect(await clusters.presence()).toEqual({
      reviewer: {
        state: "some",
        modelAvailable: "unverified",
        latest: hash,
        clusters: [
          { id: "east", hash, current: true },
          { id: "west", hash: definitionHash(reviewer), current: false },
        ],
      },
    });
  });

  it("answers none with no clusters for reviewer when no cluster registered", async () => {
    const { hash } = await harness.clusters().putAgentDefinition("reviewer", reviewer);

    expect(await harness.clusters().presence()).toEqual({ reviewer: { state: "none", modelAvailable: "unverified", latest: hash, clusters: [] } });
  });

  it("answers modelAvailable unverified for an agent definition with no settings", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: catalogListing("claude-sonnet-5-5") });
    await harness.clusters().putAgentDefinition("reviewer", {});

    expect(await harness.clusters().presence()).toMatchObject({ reviewer: { modelAvailable: "unverified" } });
  });

  it("answers nothing when no agent definition exists", async () => {
    await harness.clusters().register("east", []);

    expect(await harness.clusters().presence()).toEqual({});
  });

  it("leaves out a cluster last seen one millisecond past the live window", async () => {
    await harness.clusters(seenAgo(CLUSTER_LIVE_MINUTES * MS_PER_MINUTE + 1)).register("west", []);
    await harness.clusters().register("east", []);
    await harness.clusters().putAgentDefinition("reviewer", reviewer);

    const { reviewer: present } = await harness.clusters().presence();

    expect(present.clusters.map((cluster) => cluster.id)).toEqual(["east"]);
  });

  it("serves the body each cluster read back out of its kube", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", []);
    await clusters.putAgentDefinition("reviewer", reviewer);
    await clusters.recordHolding("east", "reviewer", reviewer);

    expect(await clusters.holdings("reviewer")).toEqual([
      { clusterId: "east", hash: definitionHash(reviewer), body: reviewer, appliedAt: FIXED_NOW },
    ]);
  });

  it("serves no holdings for a definition no cluster holds", async () => {
    await harness.clusters().register("east", []);

    expect(await harness.clusters().holdings("unknown")).toEqual([]);
  });

  it("answers modelAvailable false for reviewer tagged team:blue when only a cluster without that tag lists claude-sonnet-5-5", async () => {
    await harness.clusters().register("east", ["kind:agent", "team:blue"], { models: catalogListing("claude-haiku-4-5") });
    await harness.clusters().register("west", ["kind:agent"], { models: catalogListing("claude-sonnet-5-5") });
    await harness.clusters().putAgentDefinition("reviewer", { settings: { model: "claude-sonnet-5-5", tags: ["team:blue"], prompt: "Review the change." } });

    expect(await harness.clusters().presence()).toMatchObject({ reviewer: { modelAvailable: false } });
  });

  it.each([
    { situation: "the live cluster's catalog lists only claude-haiku-4-5", registered: [["east", ["kind:agent"], "claude-haiku-4-5"]] },
    { situation: "only west, which cannot take its visits, lists it", registered: [["east", ["kind:agent"], "claude-haiku-4-5"], ["west", ["kind:other"], "claude-sonnet-5-5"]] },
  ] as const)("answers modelAvailable false for reviewer on claude-sonnet-5-5 when $situation", async ({ registered }) => {
    for (const [id, tags, listed] of registered) {
      await harness.clusters().register(id, [...tags], { models: catalogListing(listed) });
    }

    await harness.clusters().putAgentDefinition("reviewer", { settings: { ...reviewer.settings, model: "claude-sonnet-5-5" } });

    expect(await harness.clusters().presence()).toMatchObject({ reviewer: { modelAvailable: false } });
  });
}, needs);

describeOnEachStore("changed events", (harness) => {
  it("lets only the cluster a changed event names claim it", async () => {
    await harness.clusters().register("east", []);
    await harness.clusters().putAgentDefinition("reviewer", reviewer);
    const events = harness.events();
    const byWest = await events.claim({ names: [AGENT_DEFINITION_CHANGED], tags: ["kind:agent", "cluster:west"], limit: 5, claimedBy: "west" });
    const byEast = await events.claim({ names: [AGENT_DEFINITION_CHANGED], tags: ["kind:agent", "cluster:east"], limit: 5, claimedBy: "east" });

    expect([byWest.length, byEast.length]).toEqual([0, 1]);
  });
}, needs);

describeOnEachStore("ClusterStore.remove", (harness) => {
  it("removes the cluster with its token, holdings and pending changed events, and answers whether it existed", async () => {
    const clusters = harness.clusters();

    await clusters.create("east", [], "east-hash");
    await clusters.register("west", []);
    await clusters.putAgentDefinition("reviewer", reviewer);
    await clusters.recordHolding("east", "reviewer", reviewer);

    const removed = await clusters.remove("east");
    const removedAgain = await clusters.remove("east");
    const { hash } = await clusters.putAgentDefinition("reviewer", reviewerReworded);

    expect({ removed, removedAgain }).toEqual({ removed: true, removedAgain: false }); // lore:validates specs/clusters#remove
    expect(await clusters.byTokenHash("east-hash")).toBeNull();
    expect(await clusters.holdings("reviewer")).toEqual([]);
    expect(await drainChanged(harness)).toEqual([{ tags: ["cluster:west"], payload: { id: "reviewer", hash } }]);
    expect(Object.keys(await clusters.presence())).toEqual(["reviewer"]);
  });
}, needs);
