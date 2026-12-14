// What the API reads from a request body. The bodies of a line, a station, an agent definition and a schedule are the pipeline package's, built to drop a key they do not know.
import { z } from "zod";
import { isValidCron, isValidTimezone } from "@floor/store";
import { definitionSchemas } from "@re-cinq/floor-pipeline/definition-schemas";

export const { lineBodySchema, stationBodySchema, agentDefinitionBodySchema, scheduleBodySchema } = definitionSchemas(z.object, { isValidCron, isValidTimezone });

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
