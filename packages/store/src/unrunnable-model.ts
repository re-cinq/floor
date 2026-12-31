// The refusal for an agent no live cluster can run, judged from the model catalogs its clusters report.

import type { PoolClient } from "pg";
import type { ModelCatalogStatus } from "@re-cinq/floor-contracts";
import { liveSince } from "./agent-presence.js";
import { modelAvailability } from "./model-availability.js";
import type { OpenContext } from "./open-visit.js";

/** The refusal for an agent naming a model no live cluster's catalog lists, or null when some cluster can run it or none can say. */
export async function unrunnableModelError(client: PoolClient, context: OpenContext, now: Date): Promise<string | null> {
  if (!context.agentSettings?.model) return null;
  const { rows } = await client.query<{ models: ModelCatalogStatus | null }>(`select models from clusters where last_seen_at >= $1 and tags @> $2::text[]`, [liveSince(now), context.dispatchTags]);

  return unrunnableModelRefusal(context, rows.map((row) => row.models));
}

/** The refusal for an agent whose model and fallback none of the catalogs of the live clusters that could take its visits lists, or null. */
export function unrunnableModelRefusal(context: OpenContext, catalogs: (ModelCatalogStatus | null)[]): string | null {
  const { model, modelFallback } = context.agentSettings ?? {};

  if (!model) return null;
  const candidates = modelFallback ? [model, modelFallback] : [model];
  if (candidates.some((candidate) => modelAvailability(candidate, catalogs) !== false)) return null;
  const refreshedAt = catalogs.map((catalog) => catalog?.refreshedAt ?? "").sort().at(-1);

  return `agent ${context.agentId} names model ${candidates.join(" and fallback ")}, which no cluster can run (catalog refreshed ${refreshedAt})`;
}

// The catalogs of the clusters whose tags include every wanted one: the clusters that could claim an agent's visits, as dispatch tags them.
export function catalogsTaking(clusters: { tags: string[]; models: ModelCatalogStatus | null }[], wanted: string[]): (ModelCatalogStatus | null)[] {
  return clusters.filter((cluster) => wanted.every((tag) => cluster.tags.includes(tag))).map((cluster) => cluster.models);
}
