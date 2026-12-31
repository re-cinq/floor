// What the API reads from a request body. The bodies of a line, a station, an agent definition and a schedule are the pipeline package's, built to drop a key they do not know.
import { z } from "zod";
import { isValidCron, isValidTimezone } from "@floor/store";
import { definitionSchemas } from "@re-cinq/floor-pipeline/definition-schemas";
import { enqueueEventSchema } from "@re-cinq/floor-pipeline/wire-schemas";

export const { lineBodySchema, stationBodySchema, agentDefinitionBodySchema, scheduleBodySchema } = definitionSchemas(z.object, { isValidCron, isValidTimezone });

export const bodyIdSchema = z.string().regex(/\S/, "an id is not blank");

const subsystemVersionsSchema = z.object({ version: z.string(), clis: z.record(z.string(), z.string()) });

const modelCatalogStatusSchema = z.object({
  refreshedAt: z.string(),
  vendors: z.array(
    z.object({
      vendor: z.string(),
      provider: z.string(),
      secretRefs: z.array(z.string()),
      error: z.string(),
      models: z.array(z.object({ id: z.string(), displayName: z.string() })),
    }),
  ),
});

export const pauseClusterSchema = z.object({ paused: z.boolean() });

export const rotateClusterTokenSchema = z.preprocess((payload) => payload ?? {}, z.object({ revokePrevious: z.boolean().optional() }).strict());

export const registerClusterSchema = z.object({
  tags: z.array(z.string()),
  build: z.string().optional(),
  subsystem: subsystemVersionsSchema.nullable().optional(),
  models: modelCatalogStatusSchema.nullable().optional(),
});

export const createClusterSchema = z.object({ id: z.string().min(1), tags: z.array(z.string()) });

/** A Secret's data key takes letters, digits, `-`, `_` and `.`, up to 253 characters. */
export const SECRET_KEY_PATTERN = /^[-._a-zA-Z0-9]{1,253}$/;

/** A value up to 64 KiB; a Secret holds 1 MiB in all. */
export const MAX_SECRET_VALUE_BYTES = 65_536;

export const setRepositorySecretSchema = z
  .object({
    repo: z.string().min(1),
    value: z
      .string()
      .min(1)
      .refine((value) => Buffer.byteLength(value, "utf8") <= MAX_SECRET_VALUE_BYTES, `a value takes at most ${MAX_SECRET_VALUE_BYTES} bytes`),
  })
  .strict();

export const repositorySecretReportSchema = z.object({ sealingKey: z.string().min(1) }).strict();

export const repositorySecretSettlementSchema = z.preprocess((payload) => payload ?? {}, z.object({ error: z.string().min(1).optional() }).strict());

/** A posted event's run is stored as a uuid, so one that cannot be a run's id is refused here. */
export const postedEventSchema = enqueueEventSchema.extend({ runId: z.guid().optional() });
