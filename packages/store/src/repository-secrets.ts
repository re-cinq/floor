// The Secret each repository's agents read their own secrets from, as the floor knows it: the keys it has set on every cluster, and the changes on their way there. It is the floor's own record: a cluster agent may write such a Secret and never read one. The floor never holds a value it can read: a change carries it sealed for one cluster agent's key (apps/api/src/sealing.ts). See docs/decisions.md, "A repository's secrets are changed through the floor".

import type { PgPool } from "./pg.js";
import { withTransaction } from "./rows.js";

export type SecretChangeOp = "set" | "delete";

/** A value only the cluster agent holding the private half of `keyId` can read. */
export interface SealedValue {
  keyId: string;
  ephemeralKey: string;
  nonce: string;
  ciphertext: string;
}

export interface SecretChange {
  clusterId: string;
  /** The Secret's name in the agents' namespace. */
  secret: string;
  /** The repository the Secret belongs to, which the cluster agent writes on a Secret it makes. */
  repo: string;
  key: string;
  action: SecretChangeOp;
  /** Null for a delete. */
  sealed: SealedValue | null;
}

export interface PendingSecretChange extends SecretChange {
  id: string;
  createdAt: Date;
}

export interface ClusterSecretState {
  clusterId: string;
  /** When the cluster last reported its sealing key; null when it has none on record. */
  observedAt: Date | null;
  /** The keys the floor has set in the Secret on this cluster, sorted. */
  keys: string[];
  pending: { id: string; key: string; action: SecretChangeOp; createdAt: Date }[];
  failed: { id: string; key: string; action: SecretChangeOp; error: string; settledAt: Date }[];
}

export interface RepositorySecrets {
  /** The public key a cluster agent says values are sealed for, replacing the one it said before. */
  observe(clusterId: string, sealingKey: string): Promise<void>;
  /** The sealing key of every cluster that reported one, by cluster id. */
  sealingKeys(): Promise<{ clusterId: string; sealingKey: string }[]>;
  /** Queues the changes. Each replaces the earlier changes of the same key of the same Secret on its own cluster, and the earlier sets of it on every other cluster, so no cluster applies an older value later; a delete still waiting stays, and is handed out before the set that followed it. A set that has waited a day is settled as failed. */
  queue(changes: SecretChange[]): Promise<{ clusterId: string; id: string }[]>;
  /** The changes a cluster has not settled, oldest first. A set that has waited more than a day is not among them: it is settled as failed. A delete waits until it is settled or the cluster is removed, since a key someone removed must not stay readable. */
  pending(clusterId: string): Promise<PendingSecretChange[]>;
  /** Ends a change of this cluster. Made, when `error` is left out: the key is recorded as set or as gone, and the change forgotten. Failed otherwise: kept without its value. False when the cluster has no such unsettled change. */
  settle(clusterId: string, id: string, error?: string): Promise<boolean>;
  /** One Secret on every cluster that reported a sealing key, holds a key of it or has a change of it on record, by cluster id. A cluster with only a failed set is among them: it may have written the key all the same. */
  states(secret: string): Promise<ClusterSecretState[]>;
  /** Forgets everything of a cluster that was removed. */
  forget(clusterId: string): Promise<void>;
  /** Drops a cluster's sealing key and settles every set waiting for it as failed, without its value, for a cluster whose token was revoked: nothing is sealed for it until its agent reports again. */
  unseal(clusterId: string): Promise<void>;
}

// Every cluster that reported a sealing key, holds a key of the Secret or has a change of it on record, with what is known of each.
const CLUSTERS_OF_SECRET = `select known.cluster_id, report.observed_at, held.keys
         from (
           select cluster_id from cluster_secret_reports
           union select cluster_id from cluster_repository_secrets where name = $1 and cardinality(keys) > 0
           union select cluster_id from repository_secret_changes where secret = $1
         ) known
         left join cluster_secret_reports report on report.cluster_id = known.cluster_id
         left join cluster_repository_secrets held on held.cluster_id = known.cluster_id and held.name = $1
         order by known.cluster_id collate "C"`;

/** What a set that no cluster agent took in time is shown as failed with. */
export const SET_EXPIRED = "no cluster agent took this change within a day: set the secret again";
/** What a set sealed for a cluster whose token was then revoked is shown as failed with. */
export const SET_UNSEALED = "the cluster's token was revoked before its agent took this change: set the secret again";

// A set that waited too long is settled as failed, never dropped: dropped, the key would read as set while its cluster still held the older value.
const EXPIRE_SETS = `update repository_secret_changes set settled_at = $1, error = $2, sealed = null where settled_at is null and action = 'set' and created_at < $3`;

// What a new change of a key replaces: every earlier set of it and every settled change of it, on every cluster, and an earlier delete on its own cluster when it is itself a delete. A delete still waiting is otherwise kept and handed out first, so a key someone removed is gone even if the set that followed never arrives.
const SUPERSEDE = `delete from repository_secret_changes where secret = $1 and key = $2 and (action = 'set' or settled_at is not null or (cluster_id = $3 and $4 = 'delete'))`;

/** How long a set waits for its cluster before it is shown as failed. */
export const SECRET_CHANGE_KEPT_MS = 86_400_000;

export interface PgRepositorySecretsDeps {
  pool: PgPool;
  now: () => Date;
}

export class PgRepositorySecrets implements RepositorySecrets {
  constructor(private readonly deps: PgRepositorySecretsDeps) {}

  async observe(clusterId: string, sealingKey: string): Promise<void> {
    await this.deps.pool.query(
      `insert into cluster_secret_reports (cluster_id, sealing_key, observed_at) values ($1, $2, $3)
       on conflict (cluster_id) do update set sealing_key = excluded.sealing_key, observed_at = excluded.observed_at`,
      [clusterId, sealingKey, this.deps.now()],
    );
  }

  async sealingKeys(): Promise<{ clusterId: string; sealingKey: string }[]> {
    const { rows } = await this.deps.pool.query(`select cluster_id, sealing_key from cluster_secret_reports order by cluster_id collate "C"`);

    return rows.map((row) => ({ clusterId: row.cluster_id, sealingKey: row.sealing_key }));
  }

  async queue(changes: SecretChange[]): Promise<{ clusterId: string; id: string }[]> {
    return withTransaction(this.deps.pool, async (client) => {
      const now = this.deps.now();
      const queued: { clusterId: string; id: string }[] = [];

      await client.query(EXPIRE_SETS, [now, SET_EXPIRED, new Date(now.getTime() - SECRET_CHANGE_KEPT_MS)]);

      for (const change of changes) await client.query(SUPERSEDE, [change.secret, change.key, change.clusterId, change.action]);

      for (const change of changes) {
        const { rows } = await client.query(`insert into repository_secret_changes (cluster_id, secret, repo, key, action, sealed, created_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7) returning id`, [
          change.clusterId,
          change.secret,
          change.repo,
          change.key,
          change.action,
          change.sealed ? JSON.stringify(change.sealed) : null,
          now,
        ]);

        queued.push({ clusterId: change.clusterId, id: String(rows[0].id) });
      }

      return queued;
    });
  }

  async pending(clusterId: string): Promise<PendingSecretChange[]> {
    const now = this.deps.now();

    await this.deps.pool.query(EXPIRE_SETS, [now, SET_EXPIRED, new Date(now.getTime() - SECRET_CHANGE_KEPT_MS)]);
    const { rows } = await this.deps.pool.query(`select id, cluster_id, secret, repo, key, action, sealed, created_at from repository_secret_changes where cluster_id = $1 and settled_at is null order by id`, [clusterId]);

    return rows.map((row) => ({ id: String(row.id), clusterId: row.cluster_id, secret: row.secret, repo: row.repo, key: row.key, action: row.action, sealed: row.sealed, createdAt: row.created_at }));
  }

  async settle(clusterId: string, id: string, error?: string): Promise<boolean> {
    if (!/^\d+$/.test(id)) return false;
    const unsettled = `id = $1 and cluster_id = $2 and settled_at is null`;

    if (error !== undefined) {
      const { rowCount } = await this.deps.pool.query(`update repository_secret_changes set settled_at = $3, error = $4, sealed = null where ${unsettled}`, [id, clusterId, this.deps.now(), error]);

      return rowCount === 1;
    }

    return withTransaction(this.deps.pool, async (client) => {
      const { rows } = await client.query(`delete from repository_secret_changes where ${unsettled} returning secret, key, action`, [id, clusterId]);

      if (rows.length === 0) return false;
      const [{ secret, key, action }] = rows;

      // The row is made first, so two settlements of one Secret take turns on it.
      await client.query(`insert into cluster_repository_secrets (cluster_id, name, keys) values ($1, $2, '{}') on conflict (cluster_id, name) do nothing`, [clusterId, secret]);
      const held = await client.query(`select keys from cluster_repository_secrets where cluster_id = $1 and name = $2 for update`, [clusterId, secret]);
      const [{ keys: before }] = held.rows;
      const keys = keysAfter(before, key, action);

      await client.query(`update cluster_repository_secrets set keys = $3::text[] where cluster_id = $1 and name = $2`, [clusterId, secret, keys]);

      return true;
    });
  }

  async states(secret: string): Promise<ClusterSecretState[]> {
    const [clusters, changes] = await Promise.all([
      this.deps.pool.query(
        CLUSTERS_OF_SECRET,
        [secret],
      ),
      this.deps.pool.query(`select id, cluster_id, key, action, created_at, settled_at, error from repository_secret_changes where secret = $1 order by id`, [secret]),
    ]);

    const settled: (SettledChange & { clusterId: string })[] = changes.rows.map((change) => ({
      clusterId: change.cluster_id,
      id: String(change.id),
      key: change.key,
      action: change.action,
      createdAt: change.created_at,
      settledAt: change.settled_at,
      error: change.error,
    }));

    return clusters.rows.map((row) => ({
      clusterId: row.cluster_id,
      observedAt: row.observed_at ?? null,
      keys: row.keys ?? [],
      ...changesOf(settled.filter((change) => change.clusterId === row.cluster_id)),
    }));
  }

  async forget(clusterId: string): Promise<void> {
    await withTransaction(this.deps.pool, async (client) => {
      for (const table of ["cluster_secret_reports", "cluster_repository_secrets", "repository_secret_changes"]) await client.query(`delete from ${table} where cluster_id = $1`, [clusterId]);
    });
  }

  async unseal(clusterId: string): Promise<void> {
    await withTransaction(this.deps.pool, async (client) => {
      await client.query(`delete from cluster_secret_reports where cluster_id = $1`, [clusterId]);
      await client.query(`update repository_secret_changes set settled_at = $2, error = $3, sealed = null where cluster_id = $1 and settled_at is null and action = 'set'`, [clusterId, this.deps.now(), SET_UNSEALED]);
    });
  }
}

interface SettledChange {
  id: string;
  key: string;
  action: SecretChangeOp;
  createdAt: Date;
  settledAt: Date | null;
  error: string | null;
}

function changesOf(changes: SettledChange[]): Pick<ClusterSecretState, "pending" | "failed"> {
  return {
    pending: changes.filter((change) => change.settledAt === null).map(({ id, key, action, createdAt }) => ({ id, key, action, createdAt })),
    failed: changes.filter((change) => change.settledAt !== null).map(({ id, key, action, error, settledAt }) => ({ id, key, action, error: error ?? "", settledAt: settledAt as Date })),
  };
}

/** The keys a Secret holds once a change of one key was made. */
export function keysAfter(keys: string[], key: string, action: SecretChangeOp): string[] {
  const others = keys.filter((held) => held !== key);

  return sortedKeys(action === "set" ? [...others, key] : others);
}

/** Code-point order, the same on every store. */
export function sortedKeys(keys: string[]): string[] {
  return [...new Set(keys)].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
