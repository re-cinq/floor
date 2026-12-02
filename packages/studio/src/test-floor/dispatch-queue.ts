// In-memory twin of the floor's event queue: a worker claims the events whose tags it serves.
import { randomUUID } from "node:crypto";
import { MAX_EVENT_ATTEMPTS, backoffMs } from "@re-cinq/floor-assembly-lines";
import type { ClaimedEvent } from "@re-cinq/floor-contracts";

export interface DispatchQueue {
  open(visitId: string, tag: string): void;
  end(visitId: string): void;
  claim(tags: string[], limit: number): ClaimedEvent[];
  ack(id: string): void;
  fail(id: string, failure: { permanent: boolean }): void;
}

interface QueuedEvent {
  event: ClaimedEvent;
  claimed: boolean;
  dead: boolean;
  acked: boolean;
  heldUntil: number;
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

const abortDispatchOf = (queue: QueuedEvent[], visitId: string) => {
  const dispatch = queue.find(isEventOf("station_run.dispatch", visitId));
  if (!dispatch || queue.some(isEventOf("station_run.abort", visitId))) return;
  dispatch.dead = true;
  queue.push(newQueued(newVisitEvent("station_run.abort", visitId, dispatch.event.tags)));
};

const recordFailure = (queued: QueuedEvent, now: number, { permanent }: { permanent: boolean }) => {
  queued.heldUntil = now + backoffMs(queued.event.attempts);
  queued.event = { ...queued.event, attempts: queued.event.attempts + 1 };
  queued.claimed = false;
  queued.dead ||= permanent || queued.event.attempts >= MAX_EVENT_ATTEMPTS;
};

const forEvent = (queue: QueuedEvent[], id: string, update: (queued: QueuedEvent) => void) => {
  queue.filter(({ event }) => event.id === id).forEach(update);
};

export const createDispatchQueue: (clock: () => Date) => DispatchQueue = (clock) => {
  const queue: QueuedEvent[] = [];

  return {
    open: (visitId, tag) => {
      queue.push(newQueued(newVisitEvent("station_run.dispatch", visitId, [tag])));
    },
    end: (visitId) => abortDispatchOf(queue, visitId),
    claim: (tags, limit) => {
      const handedOut = queue
        .filter(isAvailable(clock().getTime()))
        .filter(isServedBy(tags))
        .slice(0, limit);
      handedOut.forEach((queued) => {
        queued.claimed = true;
      });

      return handedOut.map(({ event }) => event);
    },
    ack: (id) => {
      forEvent(queue, id, (queued) => {
        queued.acked = true;
      });
    },
    fail: (id, failure) => {
      forEvent(queue, id, (queued) => recordFailure(queued, clock().getTime(), failure));
    },
  };
};
