// What the event and run stores hold of the walk of the one run, said as the facts of the models.
import type { FloorEvent, Run, Visit } from "@floor/store";
import type { Deps } from "../../apps/api/src/deps.js";

export async function walkEventFacts<Named>(events: Deps["events"], visits: Visit[], runName: string, named: (visit: Visit) => Named) {
  const posted = await events.listByRun(visits[0]!.runId);
  const visitOf = ({ payload }: FloorEvent) => visits.find((visit) => visit.id === (payload as { visitId: string }).visitId)!;
  const callOf = (event: FloorEvent) => named(visitOf(event));
  const called = (name: string) => posted.filter((event) => event.name === name);
  const aborted = new Set(called("station_run.abort").map((event) => visitOf(event).id));
  const claimedWhileOpen = (event: FloorEvent) => event.claimedBy !== null && (visitOf(event).report === null || aborted.has(visitOf(event).id));

  return {
    visitDispatch: called("station_run.dispatch").map((event) => [callOf(event), standingOf(event)]),
    // The floor remembers a claim on the dispatch itself; of a reported visit, its abort says the claim came before the report.
    routingClaimedOpen: called("station_run.dispatch").filter(claimedWhileOpen).map(callOf),
    visitAbort: called("station_run.abort").map(callOf),
    runEvent: posted.filter(({ name }) => name.startsWith("internal.run.")).map((event) => [runName, runEventOf(event)]),
  };
}

/** The store writes the outcome of a run as iteration_max and the models as iterationMax. */
export const modelOutcome = (outcome: string) => (outcome === "iteration_max" ? "iterationMax" : outcome);

/** The one report the model may post on an open visit of a run that has settled, and the visit the floor took it on. */
export class LateReport<Named> {
  private readonly reported: [Named, string][] = [];

  constructor(private left: string[]) {}

  note({ outcome }: Run, visit: Named): void {
    if (outcome !== "cancelled") return;
    this.reported.push([visit, outcome]);
    this.left = [];
  }

  facts() {
    return { settledReportLeft: this.left, reportedOnSettled: this.reported };
  }
}

/** The draft is the one item the models name; whatever else a replayed station produces is the replay's own. */
export const producedItems = <Named>(visits: Visit[], named: (visit: Visit) => Named) =>
  visits.filter(({ report }) => "draft" in (report?.produced ?? {})).map((visit) => [named(visit), "draft"]);

function standingOf({ deadAt, droppedAt, ackedAt, claimedAt }: FloorEvent): string {
  if (deadAt) return "dead";
  if (droppedAt) return "dropped";
  if (ackedAt) return "acked";

  return claimedAt ? "claimed" : "queued";
}

function runEventOf({ name, payload }: FloorEvent) {
  const kind = name.slice("internal.run.".length);

  return kind === "settled" ? { settledEvent: modelOutcome((payload as { outcome: string }).outcome) } : kind;
}
