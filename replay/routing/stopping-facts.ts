// What the stores hold of the run, its visits and its queue, said as the facts of the model.
import type { FloorEvent, Run, Visit } from "@floor/store";
import { ABORT, DISPATCH, NEXT_START, REPORTED, RUN_SETTLED, RUN_STARTED, isWaiting, visitIdOf } from "./stopping-queue.js";
import type { ReplayedStores } from "./stopping-stores.js";
import { stopFacts } from "../dispatch/stop-facts.js";

export type VisitName = { stationRun: [string, string, number] };

export interface Held {
  run: Run;
  visits: Visit[];
  events: FloorEvent[];
}

export interface Bookkeeping {
  claimedOpen: Set<string>;
  agents: Set<string>;
  extraLeft: boolean;
  reportLeft: boolean;
}

const PAGE = { limit: 10 };

export function nameOf({ nodeId, iteration }: Visit): VisitName {
  return { stationRun: ["one", nodeId, iteration] };
}

export async function heldBy(stores: ReplayedStores, runId: string): Promise<Held> {
  const [run, visits, events] = await Promise.all([stores.runs.get(runId), stores.runs.visits(runId), stores.events.listByRun(runId)]);

  return { run: run!, visits, events };
}

export async function runsOfLine(stores: ReplayedStores, lineId: string): Promise<number> {
  const { items: runs } = await stores.runs.list({}, PAGE);

  return runs.filter((run) => run.lineId === lineId).length;
}

export async function factsOf(stores: ReplayedStores, runId: string, bookkeeping: Bookkeeping) {
  const held = await heldBy(stores, runId);
  const [listeners, followers] = await Promise.all([runsOfLine(stores, "listener"), runsOfLine(stores, "follower")]);
  const { outcome } = held.run;

  return {
    run: [["one", held.run.lineId, outcome === null ? "open" : { settled: outcome }]],
    ...visitFacts(held, bookkeeping),
    ...queueFacts(held),
    ...stopFacts("one", held.run),
    routingRunEventHandled: Array.from({ length: listeners }, () => ["one", "started"]),
    routingFollowerStarted: Array.from({ length: followers }, () => ["one", outcome]),
    routingExtraLeft: bookkeeping.extraLeft ? [true] : [],
    routingReportLeft: bookkeeping.reportLeft && outcome !== "cancelled" ? [true] : [],
  };
}

function visitFacts({ visits }: Held, { claimedOpen, agents }: Bookkeeping) {
  const namesIn = (ids: Set<string>) => visits.filter((visit) => ids.has(visit.id)).map(nameOf);

  return {
    visit: visits.map((visit) => [nameOf(visit), standingOf(visit)]),
    routingClaimedOpen: namesIn(claimedOpen),
    agentResource: namesIn(agents),
  };
}

function standingOf({ report }: Visit): string {
  if (report === null) return "open";

  return report.outcome === "success" ? "succeeded" : report.outcome;
}

function queueFacts(held: Held) {
  return { ...dispatchFacts(held), ...abortFacts(held), ...runEventFacts(held), ...reportFacts(held) };
}

function dispatchFacts(held: Held) {
  const starts = named(held, NEXT_START);
  const nextOpened = held.visits.some((visit) => visit.nodeId === "next");

  return {
    visitDispatch: named(held, DISPATCH).map((event) => [nameOf(visitOfEvent(held, event)), dispatchStandingOf(event)]),
    replayedStartQueued: nextOpened ? [] : starts.filter(isWaiting).map(() => true),
    replayedStartDropped: starts.filter((event) => event.droppedAt !== null).map(() => true),
  };
}

function dispatchStandingOf(event: FloorEvent): string {
  if (event.droppedAt !== null) return "dropped";
  if (event.ackedAt !== null) return "acked";

  return event.claimedAt === null ? "queued" : "claimed";
}

/** An abort waits when it was posted for a reported visit while the run was open, and nobody has acked or dropped it. */
function abortFacts(held: Held) {
  const aborts = named(held, ABORT);
  const { finishedAt } = held.run;
  const waits = aborts.filter((event) => isWaiting(event) && (finishedAt === null || event.createdAt < finishedAt) && visitOfEvent(held, event).report !== null);
  const visitsOfEvents = (events: FloorEvent[]) => events.map((event) => nameOf(visitOfEvent(held, event)));

  return {
    visitAbort: visitsOfEvents(aborts),
    routingAbortWaits: visitsOfEvents(waits),
    routingAbortAcked: visitsOfEvents(aborts.filter((event) => event.ackedAt !== null)),
  };
}

function runEventFacts(held: Held) {
  const started = named(held, RUN_STARTED);
  const settled = named(held, RUN_SETTLED);

  return {
    runEvent: [...started.map(() => ["one", "started"]), ...settled.map((event) => ["one", { settledEvent: (event.payload as { outcome: string }).outcome }])],
    routingRunEventWaits: started.filter(isWaiting).map(() => ["one", "started"]),
  };
}

function reportFacts(held: Held) {
  return { routingReportQueued: named(held, REPORTED).filter(isWaiting).map((event) => nameOf(visitOfEvent(held, event))) };
}

function visitOfEvent({ visits }: Held, event: FloorEvent): Visit {
  return visits.find((visit) => visit.id === visitIdOf(event))!;
}

function named(held: Held, name: string): FloorEvent[] {
  return held.events.filter((event) => event.name === name);
}
