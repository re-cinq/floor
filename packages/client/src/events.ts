// The queue: what a worker claims from, and what anything posts to. Nothing is pushed — every worker offers its tags and takes what matches.
import type { ClaimedEvent, FloorEventView } from "@re-cinq/floor-contracts";
import type { EventFilter } from "./filters.js";
import { asked, done, doneUnless, type Reachable } from "./send.js";

const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

export interface EnqueueEvent {
  name: string;
  payload: Record<string, unknown>;
  /** The same key twice is the same event: a redelivered webhook enqueues once. One that begins with `schedule:`, `station_run.` or `internal.` is refused. */
  dedupeKey?: string;
  availableAt?: Date;
  runId?: string;
}

export interface EventsPage {
  items: FloorEventView[];
  nextCursor: string | null;
}

/** Naming a worker on ack, fail or deadLetter makes it change the event only while that worker holds the claim. */
export interface EventsApi {
  feed(filter: EventFilter, page?: { limit?: number }): Promise<EventsPage>;
  get(eventId: string): Promise<FloorEventView | null>;
  post(event: EnqueueEvent): Promise<FloorEventView>;
  /** Empty when nothing matching the tags is waiting, or only dispatches are and the cluster is paused. */
  claim(claiming: { tags: string[]; limit: number }, cluster?: string, workerId?: string): Promise<ClaimedEvent[]>;
  ack(eventId: string, workerId?: string, cluster?: string): Promise<void>;
  /** True when the claim was renewed, false when this worker no longer holds it. */
  renew(eventId: string, workerId: string): Promise<boolean>;
  /** Back on the queue after a backoff, and dead-lettered once it has been tried too often. */
  fail(eventId: string, error: string, workerId?: string, cluster?: string): Promise<void>;
  /** Straight to the dead letters: trying again would never help. */
  deadLetter(eventId: string, error: string, workerId?: string, cluster?: string): Promise<void>;
}

export function eventsApi(floor: Reachable): EventsApi {
  const refused = async (eventId: string, body: { error: string; permanent: boolean }, workerId?: string, cluster?: string): Promise<void> => {
    await done(floor, { method: "POST", path: `/events/${eventId}/fail`, body, headers: settleHeaders(workerId, cluster) });
  };

  return {
    feed: async (filter, page) => (await asked<EventsPage>(floor, { method: "GET", path: "/events", query: { ...filterQueryOf(filter), ...page } }))!,
    get: (eventId) => asked<FloorEventView>(floor, { method: "GET", path: `/events/${eventId}` }, [HTTP_NOT_FOUND]),
    post: async (event) => (await asked<FloorEventView>(floor, { method: "POST", path: "/events", body: { ...event, availableAt: event.availableAt?.toISOString() } }))!,
    claim: async (claiming, cluster, workerId) => {
      const headers = settleHeaders(workerId, cluster);

      return listOfEvents(await asked<unknown>(floor, { method: "POST", path: "/events/claim", body: claiming, headers }));
    },
    ack: async (eventId, workerId, cluster) => {
      await done(floor, { method: "POST", path: `/events/${eventId}/ack`, headers: settleHeaders(workerId, cluster) });
    },
    renew: (eventId, workerId) => doneUnless(floor, { method: "POST", path: `/events/${eventId}/renew`, headers: workerHeader(workerId) }, HTTP_CONFLICT),
    fail: (eventId, error, workerId, cluster) => refused(eventId, { error, permanent: false }, workerId, cluster),
    deadLetter: (eventId, error, workerId, cluster) => refused(eventId, { error, permanent: true }, workerId, cluster),
  };
}

// An empty id is still sent, so the floor refuses it instead of reading the caller as unnamed.
function workerHeader(workerId: string | undefined): Record<string, string> {
  return workerId === undefined ? {} : { "x-worker-id": workerId };
}

// A cluster agent names its cluster on a settle as on its claim, so a call of an address whose claim a cluster took over is told apart from it.
function settleHeaders(workerId: string | undefined, cluster: string | undefined): Record<string, string> {
  return { ...(cluster ? { "x-floor-cluster": cluster } : {}), ...workerHeader(workerId) };
}

function listOfEvents(answer: unknown): ClaimedEvent[] {
  if (answer === null) return [];
  if (!Array.isArray(answer) || !answer.every(isEvent)) throw new Error("the floor answered POST /events/claim with something that is not a list of events");

  return answer;
}

function isEvent(entry: unknown): entry is ClaimedEvent {
  if (typeof entry !== "object" || entry === null) return false;
  const { id, name } = entry as Record<string, unknown>;

  return typeof id === "string" && typeof name === "string";
}

function filterQueryOf({ stationRun, ...rest }: EventFilter): Record<string, string | boolean | undefined> {
  return { ...rest, "station-run": stationRun };
}
