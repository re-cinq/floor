// A repository's Secret on each cluster, held in plain memory and outside the snapshot: a sealed value is for a cluster agent's key of this moment, and is not worth restoring after a restart. Its behaviour mirrors the SQL in repository-secrets.ts and changes with it.

import { compareText } from "./memory-collation.js";
import { SECRET_CHANGE_KEPT_MS, SET_EXPIRED, SET_UNSEALED, keysAfter, type ClusterSecretState, type PendingSecretChange, type RepositorySecrets, type SecretChange } from "./repository-secrets.js";

interface MemoryChange extends PendingSecretChange {
  settledAt: Date | null;
  error: string | null;
}

interface MemorySecretState {
  reports: Map<string, { sealingKey: string; observedAt: Date }>;
  /** Keys by `cluster` then Secret name. */
  held: Map<string, Map<string, string[]>>;
  changes: MemoryChange[];
  lastId: number;
}

/** One shared state, so every store handed out sees the same Secrets. */
export function createMemoryRepositorySecrets(defaultNow: () => Date): (now?: () => Date) => RepositorySecrets {
  const state: MemorySecretState = { reports: new Map(), held: new Map(), changes: [], lastId: 0 };

  return (now = defaultNow) => new MemoryRepositorySecrets(state, now);
}

export class MemoryRepositorySecrets implements RepositorySecrets {
  constructor(
    private readonly state: MemorySecretState,
    private readonly now: () => Date,
  ) {}

  async observe(clusterId: string, sealingKey: string): Promise<void> {
    this.state.reports.set(clusterId, { sealingKey, observedAt: this.now() });
  }

  async sealingKeys(): Promise<{ clusterId: string; sealingKey: string }[]> {
    return this.clusterIds().map((clusterId) => ({ clusterId, sealingKey: this.state.reports.get(clusterId)!.sealingKey }));
  }

  async queue(changes: SecretChange[]): Promise<{ clusterId: string; id: string }[]> {
    const now = this.now();

    this.expireSets();
    this.state.changes = this.state.changes.filter((held) => !changes.some((change) => held.secret === change.secret && held.key === change.key && (held.action === "set" || held.settledAt !== null || (held.clusterId === change.clusterId && change.action === "delete"))));

    return changes.map((change) => {
      this.state.lastId += 1;
      const id = String(this.state.lastId);

      this.state.changes.push({ ...change, sealed: change.sealed ? { ...change.sealed } : null, id, createdAt: now, settledAt: null, error: null });

      return { clusterId: change.clusterId, id };
    });
  }

  async pending(clusterId: string): Promise<PendingSecretChange[]> {
    this.expireSets();

    return this.state.changes
      .filter((change) => change.clusterId === clusterId && change.settledAt === null)
      .map(({ id, secret, repo, key, action, sealed, createdAt }) => ({ id, clusterId, secret, repo, key, action, sealed: sealed ? { ...sealed } : null, createdAt: new Date(createdAt) }));
  }

  async settle(clusterId: string, id: string, error?: string): Promise<boolean> {
    const change = this.state.changes.find((held) => held.id === id && held.clusterId === clusterId && held.settledAt === null);

    if (!change) return false;

    if (error === undefined) {
      this.state.changes = this.state.changes.filter((held) => held !== change);
      this.keysOf(clusterId).set(change.secret, keysAfter(this.keysOf(clusterId).get(change.secret) ?? [], change.key, change.action));

      return true;
    }

    change.settledAt = this.now();
    change.error = error;
    change.sealed = null;

    return true;
  }

  async states(secret: string): Promise<ClusterSecretState[]> {
    const holding = [...this.state.held.keys()].filter((clusterId) => (this.keysOf(clusterId).get(secret) ?? []).length > 0);

    const changed = this.state.changes.filter((change) => change.secret === secret).map((change) => change.clusterId);

    return [...new Set([...this.state.reports.keys(), ...holding, ...changed])].sort(compareText).map((clusterId) => {
      const report = this.state.reports.get(clusterId);
      const changes = this.state.changes.filter((change) => change.clusterId === clusterId && change.secret === secret);

      return {
        clusterId,
        observedAt: report ? new Date(report.observedAt) : null,
        keys: [...(this.keysOf(clusterId).get(secret) ?? [])],
        pending: changes.filter((change) => change.settledAt === null).map(({ id, key, action, createdAt }) => ({ id, key, action, createdAt: new Date(createdAt) })),
        failed: changes.filter((change) => change.settledAt !== null).map(({ id, key, action, error, settledAt }) => ({ id, key, action, error: error ?? "", settledAt: new Date(settledAt as Date) })),
      };
    });
  }

  async forget(clusterId: string): Promise<void> {
    this.state.reports.delete(clusterId);
    this.state.held.delete(clusterId);
    this.state.changes = this.state.changes.filter((change) => change.clusterId !== clusterId);
  }

  async unseal(clusterId: string): Promise<void> {
    this.state.reports.delete(clusterId);
    this.failSets((change) => change.clusterId === clusterId, SET_UNSEALED);
  }

  private expireSets(): void {
    const oldest = this.now().getTime() - SECRET_CHANGE_KEPT_MS;

    this.failSets((change) => change.createdAt.getTime() < oldest, SET_EXPIRED);
  }

  private failSets(which: (change: MemoryChange) => boolean, error: string): void {
    for (const change of this.state.changes.filter((held) => held.settledAt === null && held.action === "set" && which(held))) Object.assign(change, { settledAt: this.now(), error, sealed: null });
  }

  private keysOf(clusterId: string): Map<string, string[]> {
    const held = this.state.held.get(clusterId) ?? new Map<string, string[]>();

    this.state.held.set(clusterId, held);

    return held;
  }

  private clusterIds(): string[] {
    return [...this.state.reports.keys()].sort(compareText);
  }
}
