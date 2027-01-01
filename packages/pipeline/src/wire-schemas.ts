// What a station worker sends the floor: the request bodies it claims, fails, enqueues, starts and records with, and the payload of its report. The floor and Studio's test floor read them alike.
import { z } from "zod";
import { itemKind } from "./definition-schemas.js";

const startItem = z.object({ kind: itemKind, ref: z.string(), by: z.string(), sha: z.string().optional() });

export const startRunSchema = z.object({
  repo: z.string().min(1).optional().transform((repo) => repo ?? null),
  startItems: z.record(z.string(), startItem),
  entry: z.string().optional(),
  lineHash: z.string().optional(),
});

// Postgres holds no moment before 4713 BC, and no text with a NUL byte.
const coercedDate = z.coerce.date();
const EARLIEST_STORABLE = new Date("-004712-01-01T00:00:00Z");
export const storableDate = coercedDate.min(EARLIEST_STORABLE);
export const storableText = z.string().refine((text) => !text.includes("\0"), "a NUL byte cannot be stored");

export const enqueueEventSchema = z.object({
  name: storableText,
  payload: z.record(z.string(), z.unknown()),
  dedupeKey: z.string().optional(),
  availableAt: storableDate.optional(),
  runId: z.string().optional(),
});

export const claimEventsSchema = z.object({ tags: z.array(z.string()), limit: z.number().int().positive() });

export const failEventSchema = z.object({ error: z.string(), permanent: z.boolean() });

export const recordKindSchema = z.enum(["log", "turn", "llm_call"]);

/** What a reader may list: what a worker writes, and `fallback`, the sink's own note that the agent restarted on its fallback model. */
export const readableRecordKindSchema = z.enum([...recordKindSchema.options, "fallback"]);

export const recordSchema = z.object({ kind: recordKindSchema, body: z.unknown(), occurredAt: storableDate });

/** A batch before its records are read: each is parsed on its own, so one bad record does not take the sound ones with it. */
export const recordListSchema = z.object({ records: z.array(z.unknown()).min(1) });

export const createRecordsSchema = z.object({ records: z.array(recordSchema).min(1) });

export const reportedPayloadSchema = z.object({
  visitId: z.uuid(),
  worker: z.string().optional(),
  report: z.object({
    outcome: z.string().min(1),
    produced: z.record(z.string(), z.string()).optional(),
    sessionRef: z.string().optional(),
    error: z.string().optional(),
  }),
});
