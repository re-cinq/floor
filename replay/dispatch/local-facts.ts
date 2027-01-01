// What the floor holds of the run, its visit, the dispatch and the abort, and what runs on the host, said as the facts of the model.
import type { FloorEvent, Run, Visit } from "@floor/store";
import { CLAIM_STALE_MS } from "../../packages/store/src/events.js";
import { runEventsOf } from "./run-events.js";
import { ATTEMPTS_SPENT } from "./late-calls-facts.js";
import { stopFacts } from "./stop-facts.js";

export { ATTEMPTS_SPENT };
export const WORKER = "localAgents";

export type ModelVisit = Record<string, unknown>;

export interface Held {
  run: Run;
  visit: Visit;
  events: FloorEvent[];
  /** The CLIs of the visit that are alive. */
  commands: number;
  stopped: boolean;
  now: Date;
}

export function factsOf(modelVisit: ModelVisit, held: Held) {
  return { ...runFacts(held), ...visitFacts(modelVisit, held), ...dispatchFacts(modelVisit, held), ...hostFacts(modelVisit, held) };
}

function runFacts({ run, events }: Held) {
  return { run: [["one", run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]], runEvent: runEventsOf(events), ...stopFacts("one", run) };
}

function visitFacts(modelVisit: ModelVisit, { visit, events }: Held) {
  const aborts = events.filter((event) => event.name === "station_run.abort");

  return {
    visit: [[modelVisit, visit.report?.outcome ?? "open"]],
    visitAbort: aborts.map(() => modelVisit),
    abortAcked: aborts.filter((abort) => abort.ackedAt !== null).map(() => modelVisit),
  };
}

function dispatchFacts(modelVisit: ModelVisit, { events, now }: Held) {
  const dispatch = events.find((event) => event.name === "station_run.dispatch")!;
  const holds = standingOf(dispatch) === "claimed";
  const failed = dispatch.attempts - ATTEMPTS_SPENT;

  return {
    visitDispatch: [[modelVisit, standingOf(dispatch)]],
    // The floor remembers a claim on the dispatch itself, after it is failed back or acked too.
    routingClaimedOpen: dispatch.claimedBy === null ? [] : [modelVisit],
    staleClaim: holds && now.getTime() - dispatch.claimedAt!.getTime() > CLAIM_STALE_MS ? [modelVisit] : [],
    dispatchClaim: holds ? [[modelVisit, WORKER]] : [],
    failedLaunches: failed > 0 ? [[modelVisit, failed]] : [],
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

  return attempts === ATTEMPTS_SPENT ? "queued" : { queuedAfter: attempts - ATTEMPTS_SPENT };
}
