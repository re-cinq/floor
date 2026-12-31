import { describe, expect, it } from "vitest";
import type { FloorEvent, LineBody } from "@floor/store";
import { setupTestServer } from "../test-server.js";
import { Dispatcher } from "./dispatcher.js";
import { DispatcherScene, NEEDY_STATION, WORK_STATION } from "./dispatcher.fixtures.js";

const CLAIM_BATCH = 50;

const BROKEN_NEXT_LINE: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [
    { id: "work", station: "work" },
    { id: "broken", station: "broken" },
    { id: "check", station: "check", start: "manual.work.check" },
    { id: "done" },
  ],
  edges: [
    { from: "work", to: "broken", on: "success" },
    { from: "broken", to: "done", on: "success" },
    { from: "check", to: "done", on: "always" },
  ],
};

interface SeededBrokenWalk {
  runId: string;
  reportedVisitId: string;
  openVisitId: string;
}

const { deps } = setupTestServer();
const { tickUntilIdle } = new DispatcherScene(deps);

describe("Dispatcher: what failing a run on an unopenable node leaves in the queue", () => {
  it("ends the run as error when a node cannot be opened, dropping waiting work, enqueuing aborts and settling, and keeping reports, aborts of reported visits and internal events", async () => {
    const seeded = await seedRunBeforeBrokenNode();

    await singleStepDispatcher("floor-stop").tick();

    expect(await queueAfterStop(seeded)).toEqual(
      expectedStoppedRun(seeded.runId, "error", 'node "broken": missing required need(s) plan'),
    );
  });

  it("leaves the same queue entries on a cancel as on a node that cannot be opened", async () => {
    const seeded = await seedRunBeforeBrokenNode();

    await deps().events.claim({ names: ["node.broken.start"], limit: 1, claimedBy: "floor-stop" });
    await deps().runs.cancel(seeded.runId, "stopped by caller");

    expect(await queueAfterStop(seeded)).toEqual(
      expectedStoppedRun(seeded.runId, "cancelled", "stopped by caller"),
    );
  });
});

async function seedRunBeforeBrokenNode(): Promise<SeededBrokenWalk> {
  const { definitions, runs, events } = deps();

  await definitions.put("line", "line", BROKEN_NEXT_LINE);
  await definitions.put("station", "work", WORK_STATION);
  await definitions.put("station", "broken", NEEDY_STATION);
  await definitions.put("station", "check", WORK_STATION);

  const { run } = await runs.start({ lineId: "line", repo: "r", startItems: {} });

  await tickUntilIdle();
  const [reportedVisit] = await runs.visits(run.id);

  await events.claim({ names: ["station_run.dispatch"], tags: ["station:work"], limit: 1, claimedBy: "worker-work" });
  await events.enqueue({
    name: "station_run.reported",
    payload: { visitId: reportedVisit!.id, report: { outcome: "success" } },
    runId: run.id,
  });
  await singleStepDispatcher("floor-walk").tick();

  const { visit: openVisit } = await runs.openVisitByHand(run.id, "check", "ana");

  await events.enqueue({ name: "manual.work.check", payload: { runId: run.id, requestedBy: "ana" }, runId: run.id });
  await events.enqueue({
    name: "station_run.reported",
    payload: { visitId: openVisit.id, report: { outcome: "success" } },
    dedupeKey: `station_run.reported:${openVisit.id}`,
    runId: run.id,
  });
  await events.enqueue({
    name: "internal.cost.missing",
    payload: { visitId: reportedVisit!.id, nodeId: "work" },
    runId: run.id,
  });

  return { runId: run.id, reportedVisitId: reportedVisit!.id, openVisitId: openVisit.id };
}

function singleStepDispatcher(claimedBy: string): Dispatcher {
  const { runs, events, outside, schedules, clusters } = deps();

  return new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy, batchSize: 1 });
}

async function queueAfterStop(seeded: SeededBrokenWalk) {
  const { runs, events } = deps();
  const settledRun = await runs.get(seeded.runId);
  const floorDue: FloorEvent[] = await events.claimExcept({
    excludedNames: ["station_run.dispatch", "station_run.abort"],
    limit: CLAIM_BATCH,
    claimedBy: "floor-after",
  });
  const workerDue: FloorEvent[] = await events.claim({
    names: ["station_run.dispatch", "station_run.abort"],
    tags: ["station:work", "station:check"],
    limit: CLAIM_BATCH,
    claimedBy: "worker-after",
  });
  const runEvents: FloorEvent[] = await events.listByRun(seeded.runId);
  const settledEvent = runEvents.find((event) => event.name === "internal.run.settled");

  return {
    outcome: settledRun!.outcome,
    reason: settledRun!.reason,
    dueFloorNames: floorDue.map((event) => event.name),
    dueWorkerAborts: workerDue.map((event) => ({ name: event.name, visit: visitRoleOf(event, seeded) })),
    droppedNames: runEvents.filter((event) => event.droppedAt !== null).map((event) => event.name),
    heldWorkerDispatches: runEvents
      .filter((event) => event.claimedBy === "worker-work")
      .map((event) => ({ name: event.name, droppedAt: event.droppedAt })),
    settledPayload: settledEvent!.payload,
  };
}

function expectedStoppedRun(runId: string, outcome: string, reason: string) {
  return {
    outcome,
    reason,
    dueFloorNames: ["station_run.reported", "internal.cost.missing", "internal.run.settled"],
    dueWorkerAborts: [
      { name: "station_run.abort", visit: "reported" },
      { name: "station_run.abort", visit: "open" },
    ],
    droppedNames: ["station_run.dispatch", "manual.work.check"],
    heldWorkerDispatches: [{ name: "station_run.dispatch", droppedAt: null }],
    settledPayload: { runId, lineId: "line", repo: "r", subjectKey: null, outcome, reason, args: {} },
  };
}

function visitRoleOf(event: FloorEvent, seeded: SeededBrokenWalk): string {
  const { visitId } = event.payload as { visitId: string };

  if (visitId === seeded.reportedVisitId) return "reported";
  if (visitId === seeded.openVisitId) return "open";

  return visitId;
}
