// What a list's query may hold. A value the database cannot hold is refused at the route, so every store answers it the same.
import { z } from "zod";
import { decodeRunCursor, enforce } from "@floor/store";
import { storableDate, storableText } from "@re-cinq/floor-pipeline/wire-schemas";
import { dateOf } from "./date-of.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const CLOCK_LENGTH = "YYYY-MM-DD HH:MM:SS".length;

export function pageLimitOf(value: string | undefined): number {
  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_LIMIT) : DEFAULT_LIMIT;
}

function wholeWithin(least: bigint, most: bigint) {
  const whole = z.coerce.bigint<string>();
  const bounded = whole.refine((value) => value >= least && value <= most, "out of range");

  return z.string().regex(/^-?\d+$/).pipe(bounded);
}

function isStorableTime(value: unknown): boolean {
  const date = dateOf(String(value));

  return !date || storableDate.safeParse(date).success;
}

const runId = z.guid();
const name = z.unknown().refine((value) => storableText.safeParse(String(value)).success, "a NUL byte cannot be stored").optional();

// The ends of Postgres's bigint, which numbers events, and of its integer, which numbers records.
const LEAST_EVENT_ID = BigInt("-9223372036854775808");
const MOST_EVENT_ID = BigInt("9223372036854775807");
const MOST_SEQ = BigInt("2147483647");
export const eventsQuerySchema = z.object({ run: runId.optional(), since: wholeWithin(LEAST_EVENT_ID, MOST_EVENT_ID).optional(), name });
export const recordsQuerySchema = z.object({ since: wholeWithin(BigInt(0), MOST_SEQ).optional() });
const time = z.unknown().refine(isStorableTime, "out of range").optional();
export const visitsQuerySchema = z.object({ run: runId, since: time });
export const runsQuerySchema = z.object({ since: time });
export const costsQuerySchema = z.object({ run: runId.optional(), since: time, until: time });
export const definitionsQuerySchema = z.object({ name });

const OFFSET = /[+-](0\d|1[0-5])(:[0-5]\d)?$/;

/** The store checks a cursor's shape and leaves the date in it to the database. */
export function enforceCursorDate(cursor: string | undefined): void {
  if (cursor === undefined) return;

  enforce(isCalendarMoment(decodeRunCursor(cursor).createdAt), "malformed cursor");
}

function isCalendarMoment(text: string): boolean {
  const clock = text.slice(0, CLOCK_LENGTH).replace(" ", "T");
  const date = new Date(`${clock}Z`);

  return OFFSET.test(text) && !clock.startsWith("0000") && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(clock);
}
