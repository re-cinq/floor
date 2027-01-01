// The internal.run.* events the floor posted about the one run, said as the models' runEvent facts.
import type { FloorEvent } from "../../packages/store/src/events.js";

const RUN_EVENT = "internal.run.";

export const runEventsOf = (posted: FloorEvent[]) =>
  posted.filter(({ name }) => name.startsWith(RUN_EVENT)).map(({ name, payload }) => ["one", runEventOf(name.slice(RUN_EVENT.length), payload)]);

function runEventOf(kind: string, payload: unknown) {
  return kind === "settled" ? { settledEvent: (payload as { outcome: string }).outcome } : kind;
}
