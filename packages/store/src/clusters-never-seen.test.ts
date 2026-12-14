import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const reviewer = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change." } };
const needs = { needs: ["clusters" as const, "definitions" as const] };

describeOnEachStore("ClusterStore.presence of a created cluster", (harness) => {
  it("keeps reviewer's presence at all with east alone while north is created but never seen", async () => {
    const clusters = harness.clusters();
    await clusters.register("east", ["kind:agent"]);
    const { hash } = await clusters.putAgentDefinition("reviewer", reviewer);
    await clusters.recordHolding("east", "reviewer", reviewer);
    await clusters.create("north", ["kind:agent"], "hash-north");

    const { reviewer: present } = await clusters.presence();

    expect({ state: present.state, clusters: present.clusters }).toEqual({ state: "all", clusters: [{ id: "east", hash, current: true }] });
  });
}, needs);
