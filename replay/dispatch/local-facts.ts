// What the floor holds of the run, its visit, the dispatch and the abort, and what runs on the host, said as the facts of the model.
import type { FloorEvent, Run, Visit } from "@floor/store";

export const WORKER = "localAgents";

export type ModelVisit = Record<string, unknown>;

export interface Held {
  run: Run;
  visit: Visit;
  events: FloorEvent[];
  /** The CLIs of the visit that are alive. */
  commands: number;
  stopped: boolean;
}

export function factsOf(modelVisit: ModelVisit, held: Held) {
  return { ...runFacts(held), ...visitFacts(modelVisit, held), ...dispatchFacts(modelVisit, held), ...hostFacts(modelVisit, held) };
}

function runFacts({ run }: Held) {
  return { run: [["one", run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]] };
}

function visitFacts(modelVisit: ModelVisit, { visit, events }: Held) {
  const aborts = events.filter((event) => event.name === "station_run.abort");

  return {
    visit: [[modelVisit, visit.report?.outcome ?? "open"]],
    visitAbort: aborts.map(() => modelVisit),
    abortAcked: aborts.filter((abort) => abort.ackedAt !== null).map(() => modelVisit),
  };
}

function dispatchFacts(modelVisit: ModelVisit, { events }: Held) {
  const dispatch = events.find((event) => event.name === "station_run.dispatch")!;
  const holds = standingOf(dispatch) === "claimed";

  return {
    visitDispatch: [[modelVisit, standingOf(dispatch)]],
    dispatchClaim: holds ? [[modelVisit, WORKER]] : [],
    failedLaunches: dispatch.attempts > 0 ? [[modelVisit, dispatch.attempts]] : [],
  };
}

function hostFacts(modelVisit: ModelVisit, { commands, stopped }: Held) {
  return {
    localCommand: commands > 0 ? [[modelVisit, commands]] : [],
    dispatchWorker: stopped ? [] : [WORKER],
    stoppedWorker: stopped ? [WORKER] : [],
  };
}

function standingOf({ deadAt, ackedAt, droppedAt, claimedAt, attempts }: FloorEvent): string | { queuedAfter: number } {
  const settled = [["dead", deadAt], ["dropped", droppedAt], ["acked", ackedAt], ["claimed", claimedAt]] as const;
  const mark = settled.find(([, since]) => since !== null);

  if (mark) return mark[0];

  return attempts === 0 ? "queued" : { queuedAfter: attempts };
}
