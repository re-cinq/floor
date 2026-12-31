import { expect, it } from "vitest";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import { FIXED_NOW, describeOnEachStore, drainChanged, type StoreHarnessWith } from "./store-harness.fixtures.js";

type ClusterStores = StoreHarnessWith<"clusters" | "definitions">;

const reviewer = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change." } };
const reviewerWithoutPrompt = { settings: { model: "claude-sonnet-4-6" } };

async function eastReportsARefusedReviewer(harness: ClusterStores): Promise<void> {
  const clusters = harness.clusters();

  await clusters.register("east", []);
  await clusters.putAgentDefinition("reviewer", reviewer);
  await drainChanged(harness);
  await clusters.recordRefusedHolding("east", "reviewer", reviewerWithoutPrompt);
}

describeOnEachStore("ClusterStore.recordRefusedHolding", (harness) => {
  it("holds a body without a prompt for east, keeps the put version latest and queues nothing", async () => {
    await eastReportsARefusedReviewer(harness);
    const latest = await harness.definitions().latest("agent_definition", "reviewer");

    expect({ holdings: await harness.clusters().holdings("reviewer"), latest: latest?.hash, queued: await drainChanged(harness) }).toEqual({
      holdings: [{ clusterId: "east", hash: definitionHash(reviewerWithoutPrompt), body: reviewerWithoutPrompt, appliedAt: FIXED_NOW }],
      latest: definitionHash(reviewer),
      queued: [],
    });
  });

  it("queues the put version to east when it registers again after reporting a body without a prompt", async () => {
    await eastReportsARefusedReviewer(harness);
    await harness.clusters().register("east", []);

    expect(await drainChanged(harness)).toEqual([{ tags: ["cluster:east"], payload: { id: "reviewer", hash: definitionHash(reviewer) } }]);
  });

  it("refuses a body without a prompt from ghost, never registered, and stores no holding", async () => {
    const clusters = harness.clusters();
    const outcome = await clusters.recordRefusedHolding("ghost", "reviewer", reviewerWithoutPrompt).then(() => "recorded", () => "refused");

    expect({ outcome, holdings: await clusters.holdings("reviewer") }).toEqual({ outcome: "refused", holdings: [] });
  });
}, { needs: ["clusters", "definitions"] });
