// In-memory twin of the floor's event queue: a worker claims the events whose tags it serves.
import { randomUUID } from "node:crypto";
import { MAX_EVENT_ATTEMPTS, backoffMs } from "@re-cinq/floor-assembly-lines";
import type { ClaimedEvent } from "@re-cinq/floor-contracts";

export interface DispatchStatus {
  tag: string;
  claimedBy?: string;
  claimedAt?: string;
  gaveUp?: string;
}

export interface DispatchQueue {
  dispatchOf(floorVisitId: string): DispatchStatus | undefined;
  open(visitId: string, tag: string): void;
  end(visitId: string): void;
  claim(tags: string[], limit: number, claimedBy?: string): ClaimedEvent[];
  ack(id: string): void;
  fail(id: string, failure: { permanent: boolean; error: string }): string | undefined;
}

interface QueuedEvent {
  event: ClaimedEvent;
  claimed: boolean;
  dead: boolean;
  acked: boolean;
  heldUntil: number;
  claim?: Pick<DispatchStatus, "claimedAt" | "claimedBy">;
  gaveUp?: string;
}

const isServedBy = (askedTags: string[]) => ({ event }: QueuedEvent) =>
  event.tags.every((tag) => askedTags.includes(tag));

const isAvailable = (now: number) => (queued: QueuedEvent) =>
  !queued.claimed && !queued.dead && !queued.acked && now >= queued.heldUntil;

const newQueued = (event: ClaimedEvent): QueuedEvent => ({
  event,
  claimed: false,
  dead: false,
  acked: false,
  heldUntil: 0,
});

type VisitEventName = "station_run.dispatch" | "station_run.abort";

const newVisitEvent = (name: VisitEventName, visitId: string, tags: string[]): ClaimedEvent => ({
  id: randomUUID(),
  name,
  tags,
  attempts: 0,
  payload: { visitId },
});

const isEventOf = (name: VisitEventName, visitId: string) => ({ event }: QueuedEvent) =>
  event.name === name && "visitId" in event.payload && event.payload.visitId === visitId;

const liveDispatchOf = (queue: QueuedEvent[], visitId: string) => {
  const dispatch = queue.find(isEventOf("station_run.dispatch", visitId));
  const isAborted = queue.some(isEventOf("station_run.abort", visitId));

  return isAborted ? undefined : dispatch;
};

const abortDispatchOf = (queue: QueuedEvent[], visitId: string) => {
  const dispatch = liveDispatchOf(queue, visitId);
  if (!dispatch) return;
  dispatch.dead = true;
  queue.push(newQueued(newVisitEvent("station_run.abort", visitId, dispatch.event.tags)));
};

const dispatchStatusOf = (queue: QueuedEvent[], visitId: string): DispatchStatus | undefined => {
  const dispatch = liveDispatchOf(queue, visitId);
  if (!dispatch) return undefined;
  const [tag] = dispatch.event.tags;

  return dispatch.gaveUp === undefined ? { tag, ...dispatch.claim } : { tag, gaveUp: dispatch.gaveUp };
};

const recordFailure = (queued: QueuedEvent, now: number, { permanent, error }: { permanent: boolean; error: string }) => {
  queued.heldUntil = now + backoffMs(queued.event.attempts);
  queued.event = { ...queued.event, attempts: queued.event.attempts + 1 };
  queued.claimed = false;
  queued.claim = undefined;
  queued.dead ||= permanent || queued.event.attempts >= MAX_EVENT_ATTEMPTS;
  if (queued.dead) queued.gaveUp = error;
};

const markClaimed = (queued: QueuedEvent, now: Date, claimedBy?: string) => {
  queued.claimed = true;
  queued.claim = { claimedAt: now.toISOString(), ...(claimedBy === undefined ? {} : { claimedBy }) };
};

const forEvent = (queue: QueuedEvent[], id: string, update: (queued: QueuedEvent) => void) => {
  queue.filter(({ event }) => event.id === id).forEach(update);
};

const failDispatchOf = (queue: QueuedEvent[], id: string, now: number, failure: { permanent: boolean; error: string }) => {
  forEvent(queue, id, (queued) => recordFailure(queued, now, failure));
  const failed = queue.find(({ event }) => event.id === id)?.event;

  return failed?.name === "station_run.dispatch" ? failed.payload.visitId : undefined;
};

export const createDispatchQueue: (clock: () => Date) => DispatchQueue = (clock) => {
  const queue: QueuedEvent[] = [];

  return {
    dispatchOf: (floorVisitId) => dispatchStatusOf(queue, floorVisitId),
    open: (visitId, tag) => {
      queue.push(newQueued(newVisitEvent("station_run.dispatch", visitId, [tag])));
    },
    end: (visitId) => abortDispatchOf(queue, visitId),
    claim: (tags, limit, claimedBy) => {
      const now = clock();
      const handedOut = queue
        .filter(isAvailable(now.getTime()))
        .filter(isServedBy(tags))
        .slice(0, limit);
      handedOut.forEach((queued) => {
        markClaimed(queued, now, claimedBy);
      });

      return handedOut.map(({ event }) => event);
    },
    ack: (id) => {
      forEvent(queue, id, (queued) => {
        queued.acked = true;
      });
    },
    fail: (id, failure) => {
      return failDispatchOf(queue, id, clock().getTime(), failure);
    },
  };
};
