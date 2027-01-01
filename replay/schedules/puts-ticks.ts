// The events a schedule's tick name holds, said as the model's ticks: a cadence tick is one of a midnight, and the tick of a trigger names the moment it was sent.
import type { FloorEvent } from "../../packages/store/src/events.js";

export const NIGHTLY = "nightly";
export const TICK = `schedule.${NIGHTLY}.tick`;
export const START = new Date("2026-01-01T00:00:00Z");

const DAY_MS = 86_400_000;

export function momentOf(event: Pick<FloorEvent, "payload">): number {
  return (scheduledFor(event) - START.getTime()) / DAY_MS;
}

export function isCadence(event: FloorEvent): boolean {
  return Number.isInteger(momentOf(event));
}

export function standingOf(event: FloorEvent): string {
  if (event.ackedAt !== null) return "acked";
  if (event.deadAt !== null) return "dead";
  if (event.claimedAt !== null) return "claimed";

  return event.attempts > 0 ? "retrying" : "pending";
}

export function isUnsettled(event: FloorEvent): boolean {
  return event.ackedAt === null && event.deadAt === null;
}

export function occurrence(moment: number): Date {
  return new Date(START.getTime() + moment * DAY_MS);
}

/** The body of a schedule, or of the tick that carries it. */
export function bodyOf({ payload }: { payload: unknown }): string {
  return (payload as { body: string }).body;
}

function scheduledFor({ payload }: Pick<FloorEvent, "payload">): number {
  return Date.parse((payload as { scheduledFor: string }).scheduledFor);
}
