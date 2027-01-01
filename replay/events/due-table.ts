// One event with availableAt a minute on: the step is the clock reaching that time, and whether the loop would be given the event is asked of the queue without taking it.
import { WORKER_EVENT_NAMES } from "@re-cinq/floor-assembly-lines";
import type { QueueBackend, ReplayedQueue } from "../event-queues.js";

const NAME = "replay.later";
const AVAILABLE_AT = new Date("2026-01-01T00:01:00Z");

export function dueTable(backend: QueueBackend) {
  let queued: ReplayedQueue;
  let clock = new Date();
  let id = "";

  const start = async () => {
    clock = new Date("2026-01-01T00:00:00Z");
    queued = await backend.empty(() => clock);
    id = (await queued.queue.enqueue({ name: NAME, payload: {}, availableAt: AVAILABLE_AT })).id;
  };

  const timeComes = async () => {
    clock = AVAILABLE_AT;
  };

  const read = async () => {
    const claimable = await queued.wouldClaim({ names: [NAME], limit: 1, claimedBy: "the-loop" });
    const event = await queued.queue.get(id);
    const isDue = claimable.some((candidate) => !WORKER_EVENT_NAMES.includes(candidate.name));

    return { queuedEvent: [["stray", isDue ? { eventWaiting: event!.attempts } : "notDue"]] };
  };

  return { read, table: { start, "events-available-time-comes": timeComes } };
}
