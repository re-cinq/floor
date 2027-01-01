// The facts the model holds of the run's visits and queued events, read out of what the floor holds of them.
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { Visit } from "../../packages/store/src/types.js";

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

export function visitFacts(visits: Visit[]) {
  return {
    visit: visits.map((visit) => [named(visit), standingOf(visit)]),
    openedByHand: visits.filter((visit) => visit.requestedBy !== null).map(named),
    producedItem: visits.flatMap((visit) => Object.keys(visit.report?.produced ?? {}).map((produced) => [named(visit), produced])),
  };
}

export function eventFacts(queued: FloorEvent[], visits: Visit[]) {
  const about = ({ payload }: FloorEvent) => named(visits.find((visit) => visit.id === (payload as { visitId: string }).visitId)!);
  const eventsNamed = (name: string) => queued.filter((event) => event.name === name);
  const dispatches = eventsNamed("station_run.dispatch").map((event) => [about(event), dispatchStanding(event)] as const);

  return {
    visitDispatch: dispatches.filter(([visit]) => visit.stationRun[1] !== "first"),
    visitAbort: eventsNamed("station_run.abort").map(about),
    runEvent: queued.filter((event) => event.name.startsWith("internal.run.")).map(runEventOf),
  };
}

function named(visit: Visit) {
  return { stationRun: ["one", visit.nodeId, visit.iteration] };
}

function standingOf({ report, finishedAt }: Visit): string {
  if (report !== null) return STANDINGS[report.outcome]!;

  return finishedAt === null ? "open" : "cancelled";
}

function dispatchStanding({ droppedAt }: FloorEvent): string {
  return droppedAt === null ? "queued" : "dropped";
}

function runEventOf({ name, payload }: FloorEvent) {
  const what = name.replace("internal.run.", "");

  return ["one", what === "settled" ? { settledEvent: (payload as { outcome: string }).outcome } : what];
}
