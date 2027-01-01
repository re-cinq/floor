// What the floor holds of the run, its visit and the dispatch, said as the facts of the model.
import type { FloorEvent, Run, StationBody, Visit } from "@floor/store";
import { CLAIM_STALE_MS } from "../../packages/store/src/events.js";

export interface Held {
  run: Run;
  visit: Visit;
  station: StationBody;
  events: FloorEvent[];
  dispatch: FloorEvent;
  now: Date;
  /** The dispatch has been claimed since the replay opened, while the visit was open. */
  claimedOpen: boolean;
  deadLettered: number;
  launched: unknown[];
}

export type ModelVisit = Record<string, unknown>;

const WORKER = "clusterAgent";
const RUN_EVENTS = new Map<string, (outcome: unknown) => unknown>([
  ["internal.run.started", () => "started"],
  ["internal.run.settled", (outcome) => ({ settledEvent: outcome })],
]);

export function factsOf(modelVisit: ModelVisit, held: Held) {
  return { ...runFacts(held), ...visitFacts(modelVisit, held), ...dispatchFacts(modelVisit, held), ...workerFacts(modelVisit, held) };
}

function runFacts({ run, events, station }: Held) {
  const posted = events.filter((event) => RUN_EVENTS.has(event.name));
  const writes = station.needs.some((need) => need.kind === "git" && need.access === "write");

  return {
    run: [["one", run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]],
    runEvent: posted.map((event) => ["one", RUN_EVENTS.get(event.name)!((event.payload as { outcome: unknown }).outcome)]),
    briefUngrantable: writes ? ["first"] : [],
  };
}

function visitFacts(modelVisit: ModelVisit, { visit, events, dispatch, claimedOpen }: Held) {
  const error = visit.report?.error;

  return {
    visit: [[modelVisit, visit.report?.outcome ?? "open"]],
    visitAbort: events.filter((event) => event.name === "station_run.abort").map(() => modelVisit),
    routingClaimedOpen: claimedOpen ? [modelVisit] : [],
    sweepError: error ? [[modelVisit, sweepErrorOf(error, dispatch)]] : [],
  };
}

function dispatchFacts(modelVisit: ModelVisit, { dispatch, deadLettered }: Held) {
  const failed = dispatch.attempts - deadLettered;

  return {
    visitDispatch: [[modelVisit, standingOf(dispatch)]],
    failedLaunches: failed > 0 ? [[modelVisit, failed]] : [],
  };
}

/** The one worker of this world holds whatever claim there is: a service token's claim is marked with its address. */
function workerFacts(modelVisit: ModelVisit, { dispatch, now, launched }: Held) {
  const holds = dispatch.claimedAt !== null && dispatch.ackedAt === null && dispatch.deadAt === null;
  const stale = holds && now.getTime() - dispatch.claimedAt!.getTime() > CLAIM_STALE_MS;

  return {
    dispatchWorker: [WORKER],
    stoppedWorker: [],
    dispatchClaim: holds ? [[modelVisit, WORKER]] : [],
    staleClaim: stale ? [modelVisit] : [],
    agentResource: launched,
  };
}

/** The error of the dead dispatch is the sweeper's givenUp; any other is said as it is, which no state of the model holds. */
function sweepErrorOf(error: string, dispatch: FloorEvent): string {
  return dispatch.deadAt !== null && error === dispatch.lastError ? "givenUp" : error;
}

function standingOf({ deadAt, ackedAt, droppedAt, claimedAt, attempts }: FloorEvent): string | { queuedAfter: number } {
  const settled = [["dead", deadAt], ["dropped", droppedAt], ["acked", ackedAt], ["claimed", claimedAt]] as const;
  const mark = settled.find(([, since]) => since !== null);

  if (mark) return mark[0];

  return attempts === 0 ? "queued" : { queuedAfter: attempts };
}
