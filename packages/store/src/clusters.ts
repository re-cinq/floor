// The clusters a floor drives, and what each holds of every agent definition. An agent definition is pushed, not fetched per visit: a new latest version queues one claimable event per cluster, and a cluster reports back what its kube really holds, so a version edited by hand in kube becomes the floor's own newest.

import type { Pool, PoolClient } from "pg";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import type { ModelCatalogStatus, SubsystemVersions } from "@re-cinq/floor-contracts";
import { isLive, liveSince, presenceState, type AgentPresence, type ClusterHolding } from "./agent-presence.js";
import { DefinitionsStore, type DefinitionRow, type PutResult } from "./definitions.js";
import { EventStore, type EnqueueInput, type FloorEvent } from "./events.js";
import { modelAvailability } from "./model-availability.js";
import type { OpenContext } from "./open-visit.js";
import { withTransaction } from "./rows.js";

export const AGENT_DEFINITION_CHANGED = "agent_definition.changed";

/** The tag only one cluster's claims offer, so each cluster takes its own copy of a changed event. */
export function clusterTag(clusterId: string): string {
  return `cluster:${clusterId}`;
}

export interface ClusterHoldingRow {
  clusterId: string;
  hash: string;
  body: unknown;
  appliedAt: Date;
}

export interface RecordedHolding {
  hash: string;
  /** True when the body was no version the floor knew: an edit made in kube, now the agent's newest version. */
  adopted: boolean;
}

/** What a cluster agent says it runs when it registers; an older agent sends neither. */
export interface ClusterBuild {
  build?: string;
  subsystem?: SubsystemVersions | null;
  models?: ModelCatalogStatus | null;
}

export interface ClusterVersionsRow {
  id: string;
  build: string | null;
  subsystem: SubsystemVersions | null;
  models: ModelCatalogStatus | null;
  /** True while the cluster is out of rotation: it registers, but its claims answer nothing. */
  paused: boolean;
  lastSeenAt: Date;
}

/** One cluster as the list shows it, offline or live, with the time it first registered. */
export interface ClusterListRow {
  id: string;
  tags: string[];
  registeredAt: Date;
  /** Null for a cluster made by create that has never registered. */
  lastSeenAt: Date | null;
  live: boolean;
  paused: boolean;
  build: string | null;
  subsystem: SubsystemVersions | null;
  models: ModelCatalogStatus | null;
  /** Whether a token of its own was issued; false for a cluster on the service token. */
  ownToken: boolean;
}

/** The cluster a token's hash names. */
export interface ClusterIdentity {
  id: string;
  tags: string[];
}

export interface ClusterStoreDeps {
  pool: Pool;
  now?: () => Date;
}

/** What the floor asks of its clusters, whatever keeps them. */
export interface ClusterRegistry {
  register(id: string, tags: string[], running?: ClusterBuild): Promise<void>;
  /** Creates a cluster before it is ever seen, known by the SHA-256 of its token; false when the id exists. */
  create(id: string, tags: string[], tokenHash: string): Promise<boolean>;
  /** The cluster either of whose tokens has this hash; a match on the current token retires the previous one. */
  byTokenHash(tokenHash: string): Promise<ClusterIdentity | null>;
  /** Gives a cluster a new token, known by its SHA-256; the one it replaces keeps working until the new one is first used, unless revokePrevious. False when the id is unknown. */
  rotateToken(id: string, tokenHash: string, options?: { revokePrevious?: boolean }): Promise<boolean>;
  /** Deletes a cluster with its holdings and its unsettled changed events; false when no such cluster. */
  remove(id: string): Promise<boolean>;
  putAgentDefinition(id: string, body: unknown, createdBy?: string): Promise<PutResult>;
  recordHolding(clusterId: string, definitionId: string, body: unknown): Promise<RecordedHolding>;
  holdings(definitionId: string): Promise<ClusterHoldingRow[]>;
  liveVersions(): Promise<ClusterVersionsRow[]>;
  /** Every cluster the floor knows, offline ones included, ordered by id. */
  list(): Promise<ClusterListRow[]>;
  /** Takes a registered cluster out of rotation; false when the id is unknown. */
  pause(id: string): Promise<boolean>;
  /** Puts a registered cluster back in rotation; false when the id is unknown. */
  resume(id: string): Promise<boolean>;
  /** Whether the cluster is out of rotation, however long ago it last registered; false for an unknown id. */
  isPaused(id: string): Promise<boolean>;
  presence(): Promise<Record<string, AgentPresence>>;
}

export function changedEvent(id: string, hash: string, clusterId: string): EnqueueInput {
  return { name: AGENT_DEFINITION_CHANGED, payload: { id, hash }, tags: [clusterTag(clusterId)] };
}

/** Ids of the definitions whose change for this cluster is queued and not yet settled. */
export function pendingChangeIds(events: FloorEvent[], clusterId: string): Set<string> {
  const ownTag = clusterTag(clusterId);
  const pending = events.filter((event) => event.name === AGENT_DEFINITION_CHANGED && event.tags.length === 1 && event.tags[0] === ownTag && isUnsettled(event));

  return new Set(pending.map((event) => (event.payload as { id?: string }).id).filter((id): id is string => id !== undefined));
}

function isUnsettled(event: FloorEvent): boolean {
  return event.ackedAt === null && event.deadAt === null && event.droppedAt === null;
}

export interface ClusterSnapshot {
  id: string;
  tags: string[];
  lastSeenAt: Date | null;
  models: ModelCatalogStatus | null;
}

export interface DefinitionHolding extends ClusterHolding {
  definitionId: string;
}

export interface PresenceScene {
  latest: DefinitionRow<{ settings?: { model?: string; tags?: string[] } }>[];
  clusters: ClusterSnapshot[];
  holdings: DefinitionHolding[];
  now: Date;
}

/** Every latest agent definition's presence on the live clusters, by id. */
export function presenceByDefinition({ latest, clusters, holdings, now }: PresenceScene): Record<string, AgentPresence> {
  const live = clusters.filter((cluster) => isLive(cluster.lastSeenAt, now));
  const clusterSeen = clusters.map(({ id, lastSeenAt }) => ({ id, lastSeenAt }));
  const heldByDefinition = new Map<string, DefinitionHolding[]>();

  for (const holding of holdings) {
    const held = heldByDefinition.get(holding.definitionId) ?? [];

    held.push(holding);
    heldByDefinition.set(holding.definitionId, held);
  }

  return Object.fromEntries(
    latest.map(({ id, hash, body }) => [
      id,
      {
        ...presenceState({
          latest: hash,
          clusters: clusterSeen,
          holdings: (heldByDefinition.get(id) ?? []).map(({ clusterId, hash: held }) => ({ clusterId, hash: held })),
          now,
        }),
        modelAvailable: body.settings?.model ? modelAvailability(body.settings.model, catalogsTaking(live, ["kind:agent", ...(body.settings.tags ?? [])])) : "unverified",
      },
    ]),
  );
}

export class ClusterStore implements ClusterRegistry {
  constructor(private readonly deps: ClusterStoreDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async create(id: string, tags: string[], tokenHash: string): Promise<boolean> {
    const { rowCount } = await this.deps.pool.query(
      `insert into clusters (id, tags, registered_at, last_seen_at, token_hash) values ($1, $2::text[], $3, null, $4) on conflict (id) do nothing`,
      [id, tags, this.now(), tokenHash],
    );

    return rowCount === 1;
  }

  async byTokenHash(tokenHash: string): Promise<ClusterIdentity | null> {
    await this.deps.pool.query(`update clusters set previous_token_hash = null where token_hash = $1 and previous_token_hash is not null`, [tokenHash]);
    const { rows } = await this.deps.pool.query(`select id, tags from clusters where token_hash = $1 or previous_token_hash = $1`, [tokenHash]);

    return rows[0] ? { id: rows[0].id, tags: rows[0].tags } : null;
  }

  async rotateToken(id: string, tokenHash: string, options: { revokePrevious?: boolean } = {}): Promise<boolean> {
    const { rowCount } = await this.deps.pool.query(
      `update clusters set token_hash = $2,
         previous_token_hash = case when $3 then null when previous_token_hash is not null then previous_token_hash else token_hash end
       where id = $1`,
      [id, tokenHash, options.revokePrevious ?? false],
    );

    return rowCount === 1;
  }

  async remove(id: string): Promise<boolean> {
    return withTransaction(this.deps.pool, async (client) => {
      await client.query(
        `update events set dropped_at = $3, dedupe_key = null
         where name = $1 and tags = array[$2]::text[] and acked_at is null and dead_at is null and dropped_at is null`,
        [AGENT_DEFINITION_CHANGED, clusterTag(id), this.now()],
      );
      const { rowCount } = await client.query(`delete from clusters where id = $1`, [id]);

      return rowCount === 1;
    });
  }

  /** Registers or refreshes a cluster, and queues every agent definition whose latest version it does not hold, unless one is already on its way. */
  async register(id: string, tags: string[], running: ClusterBuild = {}): Promise<void> {
    await withTransaction(this.deps.pool, async (client) => {
      await client.query(
        `insert into clusters (id, tags, registered_at, last_seen_at, build, subsystem, models) values ($1, $2::text[], $3, $3, $4, $5::jsonb, $6::jsonb)
         on conflict (id) do update set tags = excluded.tags, last_seen_at = excluded.last_seen_at, build = excluded.build, subsystem = excluded.subsystem, models = excluded.models`,
        [id, tags, this.now(), running.build ?? null, running.subsystem ? JSON.stringify(running.subsystem) : null, running.models ? JSON.stringify(running.models) : null],
      );
      await this.queueMissing(client, id);
    });
  }

  /** `DefinitionsStore.put` for an agent definition, with the new latest version queued to every cluster in the same transaction. */
  async putAgentDefinition(id: string, body: unknown, createdBy?: string): Promise<PutResult> {
    return withTransaction(this.deps.pool, (client) => this.putAndFanOut(client, id, body, createdBy));
  }

  /** What a cluster read back out of its kube. A body the floor never stored for this id is adopted as the newest version, unless the cluster only repeats what it last reported; an older stored one is only a cluster behind. */
  async recordHolding(clusterId: string, definitionId: string, body: unknown): Promise<RecordedHolding> {
    return withTransaction(this.deps.pool, async (client) => {
      const hash = definitionHash(body);
      const known = await new DefinitionsStore({ connection: client }).byHash("agent_definition", definitionId, hash);

      // A recorded hash can be unknown here: its row was written under an older hash rule.
      const repeated = known ? undefined : await this.recordedHash(client, clusterId, definitionId, body);
      const adopted = !known && !repeated;
      const held = repeated ?? hash;

      if (adopted) await this.putAndFanOut(client, definitionId, body, clusterTag(clusterId));
      await client.query(
        `insert into cluster_agent_definitions (cluster_id, definition_id, hash, body, applied_at)
         values ($1, $2, $3, $4::jsonb, $5)
         on conflict (cluster_id, definition_id) do update set hash = excluded.hash, body = excluded.body, applied_at = excluded.applied_at`,
        [clusterId, definitionId, held, JSON.stringify(body), this.now()],
      );

      return { hash: held, adopted };
    });
  }

  async holdings(definitionId: string): Promise<ClusterHoldingRow[]> {
    const { rows } = await this.deps.pool.query(
      `select cluster_id, hash, body, applied_at from cluster_agent_definitions where definition_id = $1 order by cluster_id`,
      [definitionId],
    );

    return rows.map((row) => ({ clusterId: row.cluster_id, hash: row.hash, body: row.body, appliedAt: row.applied_at }));
  }

  /** The clusters seen within CLUSTER_LIVE_MINUTES, with what each last said it runs. */
  async liveVersions(): Promise<ClusterVersionsRow[]> {
    const { rows } = await this.deps.pool.query(`select id, build, subsystem, models, paused_at, last_seen_at from clusters where last_seen_at >= $1 order by id`, [liveSince(this.now())]);

    return rows.map((row) => ({ id: row.id, build: row.build, subsystem: row.subsystem, models: row.models, paused: row.paused_at !== null, lastSeenAt: row.last_seen_at }));
  }

  async list(): Promise<ClusterListRow[]> {
    const { rows } = await this.deps.pool.query(`select id, tags, registered_at, last_seen_at, paused_at, build, subsystem, models, token_hash is not null as own_token from clusters order by id`);
    const now = this.now();

    return rows.map((row) => ({
      id: row.id,
      tags: row.tags,
      registeredAt: row.registered_at,
      lastSeenAt: row.last_seen_at,
      live: isLive(row.last_seen_at, now),
      paused: row.paused_at !== null,
      build: row.build,
      subsystem: row.subsystem,
      models: row.models,
      ownToken: row.own_token,
    }));
  }

  async isPaused(id: string): Promise<boolean> {
    const { rows } = await this.deps.pool.query(`select paused_at from clusters where id = $1`, [id]);

    return rows[0]?.paused_at != null;
  }

  async pause(id: string): Promise<boolean> {
    return this.setPausedAt(id, this.now());
  }

  async resume(id: string): Promise<boolean> {
    return this.setPausedAt(id, null);
  }

  private async setPausedAt(id: string, pausedAt: Date | null): Promise<boolean> {
    const { rowCount } = await this.deps.pool.query(`update clusters set paused_at = $2 where id = $1`, [id, pausedAt]);

    return rowCount === 1;
  }

  /** Every agent definition's presence on the live clusters, by id. */
  async presence(): Promise<Record<string, AgentPresence>> {
    const [latest, clusters, holdings] = await Promise.all([
      new DefinitionsStore({ connection: this.deps.pool }).listLatest<{ settings?: { model?: string; tags?: string[] } }>("agent_definition"),
      this.deps.pool.query(`select id, tags, last_seen_at, models from clusters order by id`),
      this.deps.pool.query(`select cluster_id, definition_id, hash from cluster_agent_definitions`),
    ]);

    return presenceByDefinition({
      latest,
      clusters: clusters.rows.map((row) => ({ id: row.id, tags: row.tags, lastSeenAt: row.last_seen_at, models: row.models })),
      holdings: holdings.rows.map((row) => ({ clusterId: row.cluster_id, definitionId: row.definition_id, hash: row.hash })),
      now: this.now(),
    });
  }

  private async recordedHash(client: PoolClient, clusterId: string, definitionId: string, body: unknown): Promise<string | undefined> {
    const { rows } = await client.query<{ hash: string }>(`select hash from cluster_agent_definitions where cluster_id = $1 and definition_id = $2 and body = $3::jsonb`, [clusterId, definitionId, JSON.stringify(body)]);

    return rows[0]?.hash;
  }

  private async putAndFanOut(client: PoolClient, id: string, body: unknown, createdBy?: string): Promise<PutResult> {
    const put = await new DefinitionsStore({ connection: client }).put("agent_definition", id, body, createdBy);

    if (!put.created) return put;
    const { rows } = await client.query(`select id from clusters order by id`);
    const events = new EventStore({ connection: client, now: this.deps.now });

    for (const cluster of rows) {
      await events.enqueue(changedEvent(id, put.hash, cluster.id));
    }

    return put;
  }

  private async queueMissing(client: PoolClient, clusterId: string): Promise<void> {
    const { rows } = await client.query(
      `select latest.id, latest.hash from (
         select distinct on (id) id, hash from definitions
         where kind = 'agent_definition' and archived_at is null
         order by id, created_at desc
       ) latest
       left join cluster_agent_definitions held on held.cluster_id = $1 and held.definition_id = latest.id
       where held.hash is distinct from latest.hash
         and not exists (
           select 1 from events
           where name = $2 and tags = array[$3]::text[] and payload->>'id' = latest.id
             and acked_at is null and dead_at is null and dropped_at is null
         )
       order by latest.id`,
      [clusterId, AGENT_DEFINITION_CHANGED, clusterTag(clusterId)],
    );
    const events = new EventStore({ connection: client, now: this.deps.now });

    for (const row of rows) {
      await events.enqueue(changedEvent(row.id, row.hash, clusterId));
    }
  }
}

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
