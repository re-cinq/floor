import { expect, it } from "vitest";
import { AGENT_DEFINITION_CHANGED } from "./clusters.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

type ClusterStores = StoreHarnessWith<"clusters" | "definitions">;

const needs = { needs: ["clusters" as const, "definitions" as const] };
const reviewer = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change." } };
const reviewerReworded = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change, carefully." } };

async function removeEast(harness: ClusterStores): Promise<void> {
  const clusters = harness.clusters();

  await clusters.create("east", [], "east-hash");
  await clusters.register("west", []);
  await clusters.putAgentDefinition("reviewer", reviewer);
  await clusters.recordHolding("east", "reviewer", reviewer);
  await clusters.remove("east");
}

async function claimChangedTags(harness: ClusterStores): Promise<string[][]> {
  const events = harness.events();
  const claimed = await events.claim({ names: [AGENT_DEFINITION_CHANGED], tags: ["cluster:east", "cluster:west"], limit: 50, claimedBy: "test" });

  await Promise.all(claimed.map((event) => events.ack(event.id)));

  return claimed.map(({ tags }) => tags);
}

describeOnEachStore("ClusterStore.remove", (harness) => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/assembly_run_storage.md#distribution-and-presence
  it("answers whether the cluster existed", async () => {
    await removeEast(harness);

    expect(await harness.clusters().remove("east")).toBe(false);
  });

  it("stops the cluster's token authenticating", async () => {
    await removeEast(harness);

    expect(await harness.clusters().byTokenHash("east-hash")).toBeNull();
  });

  it("drops its holdings", async () => {
    await removeEast(harness);

    expect(await harness.clusters().holdings("reviewer")).toEqual([]);
  });

  it("drops its pending changed events and queues none on a new version", async () => {
    await removeEast(harness);
    await claimChangedTags(harness);
    await harness.clusters().putAgentDefinition("reviewer", reviewerReworded);

    expect(await claimChangedTags(harness)).toEqual([["cluster:west"]]);
  });
}, needs);
