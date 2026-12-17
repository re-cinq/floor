// The Secret each repository's agents read their own secrets from, as the floor knows it: which keys every cluster holds, and the changes on their way there. The floor never holds a value it can read: a change carries it sealed for one cluster agent's key (apps/api/src/sealing.ts). See docs/decisions.md, "A repository's secrets are changed through the floor".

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

/** One repository Secret as a cluster holds it: its keys, never a value. */
export interface ObservedSecret {
  name: string;
  keys: string[];
  /** False for a Secret the floor did not make: an operator's, or a sync's. */
  managed: boolean;
}

export interface SecretReport {
  /** The public key values for this cluster are sealed for. */
  sealingKey: string;
  /** Every repository Secret the cluster holds. */
  secrets: ObservedSecret[];
}

export interface ClusterSecretState {
  clusterId: string;
  observedAt: Date;
  /** Null when the cluster holds no such Secret. */
  held: ObservedSecret | null;
  pending: { id: string; key: string; action: SecretChangeOp; createdAt: Date }[];
  failed: { id: string; key: string; action: SecretChangeOp; error: string; settledAt: Date }[];
}

export interface RepositorySecrets {
  /** What a cluster agent says of itself, replacing what it said before. */
  observe(clusterId: string, report: SecretReport): Promise<void>;
  /** The sealing key of every cluster that reported one, by cluster id. */
  sealingKeys(): Promise<{ clusterId: string; sealingKey: string }[]>;
  /** Queues the changes, each replacing an earlier change of the same key of the same Secret on the same cluster, and forgets every change older than a day. */
  queue(changes: SecretChange[]): Promise<{ clusterId: string; id: string }[]>;
  /** The changes a cluster has not settled, oldest first. */
  pending(clusterId: string): Promise<PendingSecretChange[]>;
  /** Ends a change of this cluster: applied when `error` is left out, and then forgotten; failed otherwise, and kept without its value. False when the cluster has no such unsettled change. */
  settle(clusterId: string, id: string, error?: string): Promise<boolean>;
  /** One Secret on every cluster that has reported, by cluster id. */
  states(secret: string): Promise<ClusterSecretState[]>;
}

/** How long a change waits for its cluster before it is forgotten. */
export const SECRET_CHANGE_KEPT_MS = 86_400_000;

export interface PgRepositorySecretsDeps {
  pool: PgPool;
  now: () => Date;
}

export class PgRepositorySecrets implements RepositorySecrets {
  constructor(private readonly deps: PgRepositorySecretsDeps) {}

  async observe(clusterId: string, { sealingKey, secrets }: SecretReport): Promise<void> {
    await withTransaction(this.deps.pool, async (client) => {
      await client.query(
        `insert into cluster_secret_reports (cluster_id, sealing_key, observed_at) values ($1, $2, $3)
         on conflict (cluster_id) do update set sealing_key = excluded.sealing_key, observed_at = excluded.observed_at`,
        [clusterId, sealingKey, this.deps.now()],
      );
      await client.query(`delete from cluster_repository_secrets where cluster_id = $1`, [clusterId]);

      for (const secret of secrets) {
        await client.query(`insert into cluster_repository_secrets (cluster_id, name, keys, managed) values ($1, $2, $3::text[], $4) on conflict (cluster_id, name) do nothing`, [
          clusterId,
          secret.name,
          sortedKeys(secret.keys),
          secret.managed,
        ]);
      }
    });
  }

  async sealingKeys(): Promise<{ clusterId: string; sealingKey: string }[]> {
    const { rows } = await this.deps.pool.query(`select cluster_id, sealing_key from cluster_secret_reports order by cluster_id collate "C"`);

    return rows.map((row) => ({ clusterId: row.cluster_id, sealingKey: row.sealing_key }));
  }

  async queue(changes: SecretChange[]): Promise<{ clusterId: string; id: string }[]> {
    return withTransaction(this.deps.pool, async (client) => {
      const now = this.deps.now();
      const queued: { clusterId: string; id: string }[] = [];

      await client.query(`delete from repository_secret_changes where created_at < $1`, [new Date(now.getTime() - SECRET_CHANGE_KEPT_MS)]);

      for (const change of changes) {
        await client.query(`delete from repository_secret_changes where cluster_id = $1 and secret = $2 and key = $3`, [change.clusterId, change.secret, change.key]);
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
    const { rows } = await this.deps.pool.query(`select id, cluster_id, secret, repo, key, action, sealed, created_at from repository_secret_changes where cluster_id = $1 and settled_at is null order by id`, [clusterId]);

    return rows.map((row) => ({ id: String(row.id), clusterId: row.cluster_id, secret: row.secret, repo: row.repo, key: row.key, action: row.action, sealed: row.sealed, createdAt: row.created_at }));
  }

  async settle(clusterId: string, id: string, error?: string): Promise<boolean> {
    if (!/^\d+$/.test(id)) return false;
    const unsettled = `id = $1 and cluster_id = $2 and settled_at is null`;
    const { rowCount } =
      error === undefined
        ? await this.deps.pool.query(`delete from repository_secret_changes where ${unsettled}`, [id, clusterId])
        : await this.deps.pool.query(`update repository_secret_changes set settled_at = $3, error = $4, sealed = null where ${unsettled}`, [id, clusterId, this.deps.now(), error]);

    return rowCount === 1;
  }

  async states(secret: string): Promise<ClusterSecretState[]> {
    const [reports, changes] = await Promise.all([
      this.deps.pool.query(
        `select report.cluster_id, report.observed_at, held.keys, held.managed
         from cluster_secret_reports report
         left join cluster_repository_secrets held on held.cluster_id = report.cluster_id and held.name = $1
         order by report.cluster_id collate "C"`,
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

    return reports.rows.map((row) => ({
      clusterId: row.cluster_id,
      observedAt: row.observed_at,
      held: row.keys ? { name: secret, keys: row.keys, managed: row.managed } : null,
      ...changesOf(settled.filter((change) => change.clusterId === row.cluster_id)),
    }));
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

/** Code-point order, the same on every store. */
export function sortedKeys(keys: string[]): string[] {
  return [...new Set(keys)].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
