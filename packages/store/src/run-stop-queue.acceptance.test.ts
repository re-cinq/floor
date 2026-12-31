import { expect, it } from "vitest";
import { REVIEW_LINE, runScenarios, startItems, startReviewRunOn, type RunScenarios } from "./assembly-run-store.fixtures.js";
import type { FloorEvent } from "./events.js";
import type { Run } from "./run-store.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const CLAIM_LIMIT = 50;

const STOP_LINE: LineBody = {
  ...REVIEW_LINE,
  nodes: [
    { id: "review", station: "review", bind: { workspace: "repo" } },
    { id: "check", station: "check" },
    { id: "done" },
  ],
  edges: [
    { from: "review", to: "check", on: "success" },
    { from: "check", to: "done", on: "always" },
  ],
};

const CHECK_STATION: StationBody = {
  kind: "service",
  outcomes: ["success", "failed"],
  needs: [],
  produces: [],
};

interface SeededStopRun {
  runId: string;
  reportedVisitId: string;
  openVisitId: string;
}

describeOnEachStore("What a stop leaves in the queue", (harness) => {
  const scenarios = runScenarios(harness);

  it("keeps queued reports, aborts of reported visits, and internal events while dropping waiting work and leaving claimed events on cancel", async () => {
    const result = await outcomeAfterStop(scenarios, (runId) => scenarios.store().cancel(runId, "no longer needed"));

    expect(result).toEqual(expectedStoppedQueue("cancelled", "no longer needed"));
  });

  it("keeps queued reports, aborts of reported visits, and internal events while dropping waiting work and leaving claimed events on fail", async () => {
    const result = await outcomeAfterStop(scenarios, (runId) => scenarios.store().fail(runId, "node cannot open"));

    expect(result).toEqual(expectedStoppedQueue("error", "node cannot open"));
  });

  it("drops a queued abort that names a reported visit of another run", async () => {
    const { store, events, seedReviewLine } = scenarios;

    await seedReviewLine(STOP_LINE);
    await events().claim({ names: ["node.review.start"], limit: 10, claimedBy: "floor-1" });

    const otherRunId = await startReviewRunOn(store, "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/901");
    const { visit: otherReported } = await store().openVisit(otherRunId, "review", 1);

    await store().report(otherReported.id, { outcome: "success" });

    const runId = await startReviewRunOn(store, "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/902");

    await events().enqueue({ name: "station_run.abort", payload: { visitId: otherReported.id }, tags: ["kind:agent"], runId });
    await store().cancel(runId, "no longer needed");

    const aborts = (await events().listByRun(runId)).filter((event) => event.name === "station_run.abort");

    expect(aborts.map((event) => event.droppedAt !== null)).toEqual([true]);
  });

  it("drops a queued abort that names no visit, even when the run has a reported visit", async () => {
    const { store, events, seedReviewLine } = scenarios;

    await seedReviewLine(STOP_LINE);

    const runId = await startReviewRunOn(store, "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/903");

    await events().claim({ names: ["node.review.start"], limit: 10, claimedBy: "floor-1" });

    const { visit: reported } = await store().openVisit(runId, "review", 1);

    await store().report(reported.id, { outcome: "success" });
    await events().enqueue({ name: "station_run.abort", payload: {}, tags: ["kind:agent"], runId });
    await store().cancel(runId, "no longer needed");

    const visitless = (await events().listByRun(runId)).filter((event) => event.name === "station_run.abort" && (event.payload as { visitId?: string }).visitId === undefined);

    expect(visitless.map((event) => event.droppedAt !== null)).toEqual([true]);
  });
}, { needs: ["runs", "definitions"] });

function expectedStoppedQueue(outcome: string, reason: string) {
  return {
    outcome,
    reason,
    claimableFloorNames: [
      "internal.run.started",
      "internal.cost.missing",
      "station_run.reported",
      "internal.run.settled",
    ],
    claimableWorkerEvents: [
      { name: "station_run.abort", visit: "reported" },
      { name: "station_run.abort", visit: "open" },
    ],
    droppedNames: ["node.check.start", "station_run.dispatch"],
    untouchedClaimed: [
      { name: "node.review.start", claimedBy: "floor-1", droppedAt: null },
      { name: "station_run.dispatch", claimedBy: "cluster-agent", droppedAt: null },
    ],
    abortVisitsInQueue: ["reported", "open"],
  };
}

async function outcomeAfterStop(scenarios: RunScenarios, stop: (runId: string) => Promise<Run>) {
  const { events } = scenarios;
  const seeded = await seedStopScenario(scenarios);
  const run = await stop(seeded.runId);
  const floorClaimed = await events().claimExcept({
    excludedNames: ["station_run.dispatch", "station_run.abort"],
    limit: CLAIM_LIMIT,
    claimedBy: "floor-2",
  });
  const workerClaimed = await events().claim({
    names: ["station_run.dispatch", "station_run.abort"],
    tags: ["kind:agent", "station:check"],
    limit: CLAIM_LIMIT,
    claimedBy: "cluster-agent-2",
  });
  const allEvents = await events().listByRun(seeded.runId);
  const aborts = allEvents.filter((event) => event.name === "station_run.abort");

  return {
    outcome: run.outcome,
    reason: run.reason,
    claimableFloorNames: floorClaimed.map((event) => event.name),
    claimableWorkerEvents: workerClaimed.map((event) => ({
      name: event.name,
      visit: abortVisitLabel(event, seeded),
    })),
    droppedNames: allEvents.filter((event) => event.droppedAt !== null).map((event) => event.name),
    untouchedClaimed: allEvents
      .filter((event) => event.claimedBy === "floor-1" || event.claimedBy === "cluster-agent")
      .map((event) => ({ name: event.name, claimedBy: event.claimedBy, droppedAt: event.droppedAt })),
    abortVisitsInQueue: aborts.map((event) => abortVisitLabel(event, seeded)),
  };
}

async function seedStopScenario(scenarios: RunScenarios): Promise<SeededStopRun> {
  const { store, definitions, events, seedReviewLine } = scenarios;

  await seedReviewLine(STOP_LINE);
  await definitions().put("station", "check", CHECK_STATION);

  const { run } = await store().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });

  await events().claim({ names: ["node.review.start"], limit: 1, claimedBy: "floor-1" });

  const { visit: reportedVisit } = await store().openVisit(run.id, "review", 1);

  await events().claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "cluster-agent" });
  await store().report(reportedVisit.id, { outcome: "success" });

  const { visit: openVisit } = await store().openVisit(run.id, "check", 1);

  await events().enqueue({
    name: "station_run.reported",
    payload: { visitId: openVisit.id, report: { outcome: "success" } },
    dedupeKey: `station_run.reported:${openVisit.id}`,
    runId: run.id,
  });

  return { runId: run.id, reportedVisitId: reportedVisit.id, openVisitId: openVisit.id };
}

function abortVisitLabel(event: FloorEvent, seeded: SeededStopRun): string {
  const { visitId } = event.payload as { visitId: string };

  return labelVisit(visitId, seeded);
}

function labelVisit(visitId: string, seeded: SeededStopRun): string {
  if (visitId === seeded.reportedVisitId) return "reported";
  if (visitId === seeded.openVisitId) return "open";

  return visitId;
}
