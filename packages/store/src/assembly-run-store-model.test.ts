import { beforeEach, describe, expect, it } from "vitest";
import type { ModelCatalogStatus } from "@re-cinq/floor-contracts";
import { ClusterStore } from "./clusters.js";
import { FIXED_NOW, REVIEWER_AGENT_DEFINITION, runScenarios, setupStoreFixture } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const { pool, store, events, openEntryVisit } = setupStoreFixture();

const SONNET_5_AGENT = { settings: { ...REVIEWER_AGENT_DEFINITION.settings, model: "claude-sonnet-5-5" } };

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

  it("leaves the visit open when no cluster is live", async () => {
    const { visitId } = await openVisitOn(undefined, SONNET_5_AGENT);

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });

  it("leaves the visit open when the live cluster has no catalog", async () => {
    await harness.clusters().register("east", ["kind:agent"]);
    const { visitId } = await openVisitOn(undefined, SONNET_5_AGENT);

    expect((await harness.runs().visit(visitId))?.report).toBeNull();
  });
}, { needs: ["clusters", "runs", "definitions"] });

const HAIKU_ONLY_CATALOG: ModelCatalogStatus = {
  refreshedAt: "2026-11-28T09:00:00Z",
  vendors: [{ vendor: "claude", provider: "anthropic", secretRefs: [], error: "", models: [{ id: "claude-haiku-4-5", displayName: "Haiku" }] }],
};

beforeEach(async () => {
  await pool().query("truncate clusters cascade");
});

describe("AssemblyRunStore.openVisit with a model no cluster can run", () => {
  it("fails a visit of an agent on claude-sonnet-5-5 at once when the only cluster's catalog lists claude-haiku-4-5, and dispatches nothing", async () => {
    await new ClusterStore({ pool: pool(), now: () => FIXED_NOW }).register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });

    const { runId, visitId } = await openEntryVisit(undefined, { settings: { ...REVIEWER_AGENT_DEFINITION.settings, model: "claude-sonnet-5-5" } });
    const dispatches = (await events().listByRun(runId)).filter((event) => event.name === "station_run.dispatch");

    expect({ visit: await store().visit(visitId), dispatches }).toMatchObject({
      visit: { report: { outcome: "failed", error: "agent reviewer names model claude-sonnet-5-5, which no cluster can run (catalog refreshed 2026-11-28T09:00:00Z)" } },
      dispatches: [],
    });
  });

  it("fails a visit on claude-sonnet-5-5 when only a cluster without the dispatch tags lists it", async () => {
    const clusters = new ClusterStore({ pool: pool(), now: () => FIXED_NOW });
    const sonnetCatalog: ModelCatalogStatus = { ...HAIKU_ONLY_CATALOG, vendors: [{ ...HAIKU_ONLY_CATALOG.vendors[0], models: [{ id: "claude-sonnet-5-5", displayName: "Sonnet" }] }] };

    await clusters.register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });
    await clusters.register("west", ["kind:other"], { models: sonnetCatalog });
    const { visitId } = await openEntryVisit(undefined, { settings: { ...REVIEWER_AGENT_DEFINITION.settings, model: "claude-sonnet-5-5" } });

    expect((await store().visit(visitId))?.report).toMatchObject({ outcome: "failed" });
  });

  it("leaves a visit on claude-sonnet-5-5 open when the only cluster with a catalog was last seen ten minutes ago", async () => {
    const stale = new Date(FIXED_NOW.getTime() - 10 * 60_000);

    await new ClusterStore({ pool: pool(), now: () => stale }).register("east", ["kind:agent"], { models: HAIKU_ONLY_CATALOG });
    const { visitId } = await openEntryVisit(undefined, { settings: { ...REVIEWER_AGENT_DEFINITION.settings, model: "claude-sonnet-5-5" } });

    expect((await store().visit(visitId))?.report).toBeNull();
  });
});
