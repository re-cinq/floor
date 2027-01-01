// What the queue holds of a run, said as the event facts of the models.
import type { FloorEvent } from "../../packages/store/src/events.js";
import { callOf, type Harness } from "./world.js";

export async function queueFacts(harness: Pick<Harness, "runs" | "events">, runId: string) {
  const [events, visits] = await Promise.all([harness.events().listByRun(runId), harness.runs().visits(runId)]);
  const calls = new Map(visits.map((visit) => [visit.id, callOf(visit)]));
  const callsNamed = (name: string) => events.filter((event) => event.name === name).map((event) => ({ event, call: calls.get((event.payload as { visitId: string }).visitId)! }));

  return {
    runEvent: events.filter(isRunEvent).map((event) => ["one", runEventOf(event)]),
    visitDispatch: callsNamed("station_run.dispatch").map(({ event, call }) => [call, standingOf(event)]),
    visitAbort: callsNamed("station_run.abort").map(({ call }) => call),
  };
}

const isRunEvent = ({ name }: FloorEvent) => name.startsWith("internal.run.");

function runEventOf({ name, payload }: FloorEvent) {
  const kind = name.slice("internal.run.".length);

  if (kind !== "settled") return kind;
  const { outcome } = payload as { outcome: string };

  return { settledEvent: outcome === "iteration_max" ? "iterationMax" : outcome };
}

function standingOf({ droppedAt, claimedAt }: FloorEvent): string {
  if (droppedAt) return "dropped";

  return claimedAt ? "claimed" : "queued";
}
