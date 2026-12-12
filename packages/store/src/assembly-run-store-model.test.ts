import { expect, it } from "vitest";
import type { ModelCatalogStatus } from "@re-cinq/floor-contracts";
import { FIXED_NOW, REVIEWER_AGENT_DEFINITION, runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const SONNET_5_AGENT = { settings: { ...REVIEWER_AGENT_DEFINITION.settings, model: "claude-sonnet-5-5" } };
const fallingBackTo = (modelFallback: string) => ({ settings: { ...SONNET_5_AGENT.settings, modelFallback } });

describeOnEachStore("RunStore.openVisit on an agent naming claude-sonnet-5-5", (harness) => {
  const { openEntryVisit: openVisitOn } = runScenarios(harness);

  it("fails the visit with the unrunnable-model error and dispatches nothing when the only live cluster lists claude-haiku-4-5", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });

    const { runId, visitId } = await openVisitOn(undefined, SONNET_5_AGENT);
    const dispatches = (await harness.events().listByRun(runId)).filter((event) => event.name === "station_run.dispatch");

    expect({ visit: (await harness.runs().visit(visitId))?.report, dispatches }).toMatchObject({
      visit: { outcome: "failed", error: "agent reviewer names model claude-sonnet-5-5, which no cluster can run (catalog refreshed 2026-11-28T09:00:00Z)" },
      dispatches: [],
    });
  });

  it("leaves the visit open when the only live cluster lists the fallback claude-haiku-4-5 but not the model", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });

    const { visitId } = await openVisitOn(undefined, fallingBackTo("claude-haiku-4-5"));

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });

  it("leaves the visit open when the live cluster cannot tell whether it runs the fallback gemini-4-argon", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });

    const { visitId } = await openVisitOn(undefined, fallingBackTo("gemini-4-argon"));

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });

  it("fails the visit naming both models when the live cluster lists neither claude-sonnet-5-5 nor the fallback claude-opus-5-5", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });

    const { visitId } = await openVisitOn(undefined, fallingBackTo("claude-opus-5-5"));

    expect((await harness.runs().visit(visitId))?.report).toMatchObject({
      outcome: "failed",
      error: "agent reviewer names model claude-sonnet-5-5 and fallback claude-opus-5-5, which no cluster can run (catalog refreshed 2026-11-28T09:00:00Z)",
    });
  });

  it("leaves the visit open when no cluster is live", async () => {
    const { visitId } = await openVisitOn(undefined, SONNET_5_AGENT);

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });

  it("leaves the visit open when the live cluster has no catalog", async () => {
    await harness.clusters().register("east", ["kind:agent"]);
    const { visitId } = await openVisitOn(undefined, SONNET_5_AGENT);

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });

  it("leaves the visit open when the agent names no model, even if the live cluster has a catalog", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });
    const { visitId } = await openVisitOn(undefined, REVIEWER_AGENT_DEFINITION);

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });

  it("fails the visit when only a cluster without the dispatch tags lists claude-sonnet-5-5", async () => {
    await harness.clusters().register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });
    await harness.clusters().register("west", ["kind:other"], { models: SONNET_ONLY_CATALOG });

    const { visitId } = await openVisitOn(undefined, SONNET_5_AGENT);

    expect((await harness.runs().visit(visitId))?.report).toMatchObject({ outcome: "failed" });
  });

  it("leaves the visit open when the only cluster with a catalog was last seen ten minutes ago", async () => {
    const stale = new Date(FIXED_NOW.getTime() - 10 * 60_000);
    await harness.clusters(() => stale).register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });

    const { visitId } = await openVisitOn(undefined, SONNET_5_AGENT);

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });
}, { needs: ["clusters", "runs", "definitions"] });

const HAIKU_ONLY_CATALOG: ModelCatalogStatus = {
  refreshedAt: "2026-11-28T09:00:00Z",
  vendors: [{ vendor: "claude", provider: "anthropic", secretRefs: [], error: "", models: [{ id: "claude-haiku-4-5", displayName: "Haiku" }] }],
};

const SONNET_ONLY_CATALOG: ModelCatalogStatus = {
  ...HAIKU_ONLY_CATALOG,
  vendors: [{ ...HAIKU_ONLY_CATALOG.vendors[0], models: [{ id: "claude-sonnet-5-5", displayName: "Sonnet" }] }],
};
