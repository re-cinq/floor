// What the queue holds of the event, said as the facts of the model, and the words the replay and the queue share.
import type { FloorEvent } from "../../packages/store/src/events.js";

export const LOOP = "the-loop";
export const HANDLED_KEY = "replayed";
export const HANDLING_ERROR = "the handler threw";
export const REFUSAL = "the store refused it";
export const LATE_ERROR = "said too late";

export interface Observed {
  key: string;
  stale: boolean;
  lastSaid: string | null;
}

export function isSettled(event: FloorEvent): boolean {
  return settledAs(event).length > 0;
}

/** deadErrorRewritten is a fact no rule of the model makes any more, so it is returned only when the queue has it. */
export function factsOf(event: FloorEvent, observed: Observed) {
  const { key, lastSaid } = observed;
  const isDead = event.deadAt !== null;

  return {
    queuedEvent: [[key, standingOf(event, observed)]],
    storeRefused: isDead && event.lastError === REFUSAL ? [key] : [],
    ...(isDead && event.lastError !== lastSaid ? { deadErrorRewritten: [key] } : {}),
  };
}

/** An event settled twice over stands as both, which no standing of the model is. */
function standingOf(event: FloorEvent, { stale }: Observed): string | Record<string, number> {
  const settled = settledAs(event);

  if (settled.length > 0) return settled.join(" and ");
  if (event.claimedAt === null) return { eventWaiting: event.attempts };

  return stale ? { eventClaimStale: event.attempts } : { eventClaimed: event.attempts };
}

function settledAs(event: FloorEvent): string[] {
  const marks = [
    { standing: "acked", since: event.ackedAt },
    { standing: "dead", since: event.deadAt },
    { standing: "dropped", since: event.droppedAt },
  ];

  return marks.filter(({ since }) => since !== null).map(({ standing }) => standing);
}
