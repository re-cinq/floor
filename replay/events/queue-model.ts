// An event of the queue said as the model says it: what makes it one event, and how it stands.
import type { FloorEvent } from "../../packages/store/src/events.js";

export function standingOf(event: FloorEvent): string | Record<string, number> {
  if (event.ackedAt !== null) return "acked";
  if (event.deadAt !== null) return "dead";
  if (event.droppedAt !== null) return "dropped";

  return event.claimedAt === null ? { eventWaiting: event.attempts } : { eventClaimed: event.attempts };
}

/** An internal event about the run the model calls so, as the key the model queues it under. */
export function internalKey(event: FloorEvent, run: string) {
  const what = event.name.replace("internal.run.", "");
  const { outcome } = event.payload as { outcome: string };

  return { internalAbout: [run, what === "settled" ? { settledEvent: outcome } : what] };
}
