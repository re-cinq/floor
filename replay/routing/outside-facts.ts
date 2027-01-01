// What the store holds of the runs and of the events posted at them, said as the facts of the routing models.
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { Run, Visit } from "../../packages/store/src/types.js";
import { PERSON, stateOf, type Harness } from "../ending/world.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";
import type { Call, Kind, OutsideReplay, Posted } from "./outside-replay.js";
import { FOLLOW_LINE, SHOP_REPO, SUBJECT_KEY } from "./outside-worlds.js";

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

interface Held {
  name: string;
  run: Run;
  visits: Visit[];
  events: FloorEvent[];
}

interface Handled extends Posted {
  event: FloorEvent;
}

export async function outsideFacts(replay: OutsideReplay) {
  const held = await heldRuns(replay);
  const handled = await handledEvents(replay);
  const posted = postedFacts(held, handled);
  const consumed = posted.redeliveredAfterReport || Object.values(posted.consuming).some((facts) => facts.length > 0);

  return {
    ...walkFacts(held),
    idleRun: [...replay.idle].filter(([name]) => !held.some((one) => one.name === name)).map(([name]) => name),
    routingExtraLeft: consumed ? [] : [true],
    routingHandLeft: replay.handLeft,
    routingHandFound: replay.found,
    ...posted.consuming,
    ...posted.other,
  };
}

async function heldRuns(replay: OutsideReplay): Promise<Held[]> {
  const { harness, runs } = replay;
  const { items: listed } = await harness.runs().list({}, { limit: 100 });
  const names = new Map([...runs].map(([name, id]) => [id, name]));
  const walked = listed.filter((run) => run.lineId !== FOLLOW_LINE);

  return Promise.all(walked.map((run) => heldRun(harness, run, names.get(run.id) ?? "unexpected")));
}

async function heldRun(harness: Harness, run: Run, name: string): Promise<Held> {
  const [visits, events] = await Promise.all([harness.runs().visits(run.id), harness.events().listByRun(run.id)]);

  return { name, run, visits, events };
}

async function handledEvents({ harness, posted }: OutsideReplay): Promise<Handled[]> {
  return Promise.all(posted.map(async (record) => ({ ...record, event: (await harness.events().get(record.eventId))! })));
}

const callIn = (held: Held[], visitId: string): Call => {
  const owner = held.find((one) => one.visits.some((visit) => visit.id === visitId))!;
  const visit = owner.visits.find((candidate) => candidate.id === visitId)!;

  return { stationRun: [owner.name, visit.nodeId, visit.iteration] };
};

function walkFacts(held: Held[]) {
  const perVisit = held.flatMap(({ name, visits }) => visits.map((visit) => ({ visit, call: { stationRun: [name, visit.nodeId, visit.iteration] } })));
  const callOf = (visitId: string) => callIn(held, visitId);
  const named = (name: string) => held.flatMap(({ events }) => events.filter((event) => event.name === name));
  const visitOf = (event: FloorEvent) => callOf((event.payload as { visitId: string }).visitId);

  return {
    run: held.map(({ name, run }) => [name, run.lineId, stateOf(run)]),
    runAbout: held.filter(({ run }) => run.subjectKey === SUBJECT_KEY).map(({ name }) => [name, "one"]),
    runRepo: held.filter(({ run }) => run.repo === SHOP_REPO).map(({ name }) => [name, "shop"]),
    visit: perVisit.map(({ visit, call }) => [call, visit.report === null ? "open" : STANDINGS[visit.report.outcome]]),
    producedItem: perVisit.filter(({ visit }) => "draft" in (visit.report?.produced ?? {})).map(({ call }) => [call, "draft"]),
    openedByHand: perVisit.filter(({ visit }) => visit.requestedBy === PERSON).map(({ call }) => call),
    runEvent: held.flatMap(({ name, events }) => events.filter(isRunEvent).map((event) => [name, runEventOf(event)])),
    visitDispatch: named("station_run.dispatch").map((event) => [visitOf(event), standingOf(event)]),
    visitAbort: named("station_run.abort").map(visitOf),
    runRefused: held.flatMap(({ name, run }) => refusedFacts(name, run).runRefused),
    routingStopDone: held.flatMap(({ name, run }) => stopFacts(name, run).routingStopDone),
  };
}

const isRunEvent = ({ name }: FloorEvent) => name.startsWith("internal.run.");

function runEventOf({ name, payload }: FloorEvent) {
  const kind = name.slice("internal.run.".length);

  return kind === "settled" ? { settledEvent: (payload as { outcome: string }).outcome } : kind;
}

function standingOf({ droppedAt, claimedAt }: FloorEvent): string {
  if (droppedAt) return "dropped";

  return claimedAt ? "claimed" : "queued";
}

const deadSaying = ({ event }: Handled, words: string) => event.deadAt !== null && event.lastError!.includes(words);

const answeredIds = ({ event }: Handled) => (event.payload as { answeredVisitIds?: string[] }).answeredVisitIds ?? [];

const ackedUnanswered = (record: Handled) => record.event.ackedAt !== null && record.event.deadAt === null && answeredIds(record).length === 0;

const answeredBy = (held: Held[], records: Handled[]) => records.flatMap((record) => answeredIds(record).map((visitId) => callIn(held, visitId)));

function postedFacts(held: Held[], handled: Handled[]) {
  const ofKind = (kind: Kind) => handled.filter((record) => record.kind === kind);
  const redelivered = ofKind("redelivery").filter(({ event }) => event.ackedAt !== null);

  return {
    redeliveredAfterReport: redelivered.some((record) => record.reported),
    consuming: {
      routingVisitAlreadyOpen: ofKind("iteration").filter((record) => deadSaying(record, "already has an open visit")).map(({ call }) => call),
      routingRefusedOnFinished: ofKind("iteration").filter((record) => deadSaying(record, "is already finished")).map(({ run }) => run),
      routingReportFoundNoVisit: ofKind("by-id").filter((record) => record.runOpen && ackedUnanswered(record)).map(({ run }) => run),
      routingUnfoundAcked: ofKind("unfound").filter((record) => record.notFound && ackedUnanswered(record)).map(() => "one"),
      routingUnknownRunDeadLettered: ofKind("unknown-run").filter((record) => deadSaying(record, "no run")).map(({ run }) => run),
      routingBadRunRefDeadLettered: ofKind("bad-run").some((record) => deadSaying(record, "run event:") && !record.started) ? [true] : [],
      routingAnsweredAndStarted: answeredBy(held, ofKind("answer-and-start").filter((record) => record.started)),
    },
    other: {
      routingAnswered: answeredBy(held, ofKind("by-subject")),
      routingHandRedelivered: redelivered.map(({ call }) => call),
    },
  };
}
