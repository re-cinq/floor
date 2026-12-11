import { expect, it } from "vitest";
import type { LineBody, StationBody } from "./types.js";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const HUMAN_STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };
const HUMAN_LINE: LineBody = {
  entry: "plan",
  exit: "done",
  args: {},
  nodes: [{ id: "plan", station: "planner" }, { id: "done" }],
  edges: [{ from: "plan", to: "done", on: "success" }],
};
const ONE_MS = 1;
const ONE_MINUTE = 60_000;
const FAR_FUTURE = new Date("2999-01-01T00:00:00Z");

describeOnEachStore("RunStore.overdueVisits", (harness) => {
  const { store, definitions, openEntryVisit } = runScenarios(harness);

  async function openEntryVisitWithDeadline() {
    const { runId, visitId } = await openEntryVisit();
    const [visit] = await store().visits(runId);

    return { visitId, visit, deadline: visit.deadline as Date };
  }

  it("returns nothing for an open visit before its deadline", async () => {
    const { deadline } = await openEntryVisitWithDeadline();

    expect(await store().overdueVisits(new Date(deadline.getTime() - ONE_MS))).toEqual([]);
  });

  it("returns nothing for an open visit at exactly its deadline", async () => {
    const { deadline } = await openEntryVisitWithDeadline();

    expect(await store().overdueVisits(deadline)).toEqual([]);
  });

  it("returns nothing for a reported visit past its deadline", async () => {
    const { visitId, deadline } = await openEntryVisitWithDeadline();
    await store().report(visitId, { outcome: "success" });

    expect(await store().overdueVisits(new Date(deadline.getTime() + ONE_MS))).toEqual([]);
  });

  it("returns nothing for a human visit, which has no deadline", async () => {
    await definitions().put("line", "human-line", HUMAN_LINE);
    await definitions().put("station", "planner", HUMAN_STATION);
    const { run } = await store().start({ lineId: "human-line", repo: "github.com/re-cinq/lore", startItems: {} });
    await store().openVisit(run.id, "plan", 1);

    expect(await store().overdueVisits(FAR_FUTURE)).toEqual([]);
  });

  it("returns an open visit one millisecond past its deadline", async () => {
    const { visit, deadline } = await openEntryVisitWithDeadline();

    expect(await store().overdueVisits(new Date(deadline.getTime() + ONE_MS))).toEqual([visit]);
  });

  it("moves an open visit's deadline, so it is overdue only after the new one", async () => {
    const { visitId, visit, deadline } = await openEntryVisitWithDeadline();
    const moved = new Date(deadline.getTime() + ONE_MINUTE);

    await store().extendDeadline(visitId, moved);

    expect({ atOldDeadline: await store().overdueVisits(new Date(deadline.getTime() + ONE_MS)), afterNew: await store().overdueVisits(new Date(moved.getTime() + ONE_MS)) }).toEqual({ atOldDeadline: [], afterNew: [{ ...visit, deadline: moved }] });
  });

  it("leaves a reported visit's deadline as it was", async () => {
    const { visitId, deadline } = await openEntryVisitWithDeadline();
    await store().report(visitId, { outcome: "success" });

    await store().extendDeadline(visitId, FAR_FUTURE);

    expect((await store().visit(visitId))?.deadline).toEqual(deadline);
  });
}, { needs: ["runs", "definitions"] });
