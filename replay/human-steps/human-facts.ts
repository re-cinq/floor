// What the store holds of the one run that waits for people, said as the facts of the human-steps models.
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { Visit } from "../../packages/store/src/types.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";
import { queueFacts } from "../ending/queue-facts.js";
import { RUN, walkFacts } from "../ending/world.js";
import type { HumanReplay } from "./human-replay.js";
import { EVENTS, PERSON } from "./planning.js";

export interface HeldEvent {
  eventId: string;
  /** The human visit that stood open when a start by hand was posted, and the node the start named. */
  found?: string;
  nodeId?: string;
}

const callOf = ({ nodeId, iteration }: Visit) => ({ stationRun: [RUN, nodeId, iteration] });

const harnessOf = ({ floor }: HumanReplay) => ({ runs: () => floor.runs, events: () => floor.events });

export async function humanFacts(replay: HumanReplay) {
  const { floor, runId, given } = replay;
  const [run, visits, walk] = await Promise.all([floor.runs.get(runId), floor.runs.visits(runId), walkFacts(harnessOf(replay), runId)]);
  const routed = given.routed ? await routedFacts(replay, visits) : {};
  const answered = given.due.length > 0 ? { humanEventDue: replay.due, humanReportByEvent: await reportsByEvent(replay, visits) } : {};

  return { ...walk, ...refusedFacts(RUN, run!), humanReportByPerson: visits.filter((visit) => visit.worker === PERSON).map(callOf), ...answered, ...routed };
}

const postedBy = ({ floor, handled }: HumanReplay): Promise<FloorEvent[]> => Promise.all(handled.map(async ({ eventId }) => (await floor.events.get(eventId))!));

/** The floor keeps the event that answered as the visit's worker, and what its payload said on the event. */
async function reportsByEvent(replay: HumanReplay, visits: Visit[]) {
  const posted = await postedBy(replay);
  const saidTo = (visit: Visit) => posted.map((event) => event.payload as { answeredVisitIds?: string[]; decision: string }).find((payload) => payload.answeredVisitIds?.includes(visit.id))!;
  const names = new Map(Object.entries(EVENTS).map(([model, floor]) => [`event:${floor}`, model]));
  const answered = visits.filter((visit) => names.has(visit.worker ?? ""));

  return answered.map((visit) => [callOf(visit), names.get(visit.worker!), saidTo(visit).decision]);
}

async function routedFacts(replay: HumanReplay, visits: Visit[]) {
  const { floor, runId, handled } = replay;
  const [queue, run, posted] = await Promise.all([queueFacts(harnessOf(replay), runId), floor.runs.get(runId), postedBy(replay)]);
  const visitOf = (id: string) => visits.find((visit) => visit.id === id)!;
  const returned = handled.filter((record, index) => isReturned(record, posted[index]!, visits));

  return {
    ...queue,
    ...stopFacts(RUN, run!),
    humanHandStartLeft: replay.handLeft ? [true] : [],
    routingHandFound: handled.map(({ found, nodeId }) => [callOf(visitOf(found!)), nodeId]),
    humanStartReturned: returned.map(({ found }) => callOf(visitOf(found!))),
  };
}

/** A start that named the node of the open human visit was handled, and that node has no visit a start by hand made. */
function isReturned({ found, nodeId }: HeldEvent, event: FloorEvent, visits: Visit[]): boolean {
  const waiting = visits.find((visit) => visit.id === found)!;
  const opened = visits.some((visit) => visit.nodeId === nodeId && visit.requestedBy === PERSON);

  return event.ackedAt !== null && waiting.nodeId === nodeId && !opened;
}
