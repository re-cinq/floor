// A repository's Secret on each cluster, held in plain memory and outside the snapshot: a sealed value is for a cluster agent's key of this moment, and is not worth restoring after a restart. Its behaviour mirrors the SQL in repository-secrets.ts and changes with it.

import { compareText } from "./memory-collation.js";
import { SECRET_CHANGE_KEPT_MS, sortedKeys, type ClusterSecretState, type ObservedSecret, type PendingSecretChange, type RepositorySecrets, type SecretChange, type SecretReport } from "./repository-secrets.js";

interface MemoryChange extends PendingSecretChange {
  settledAt: Date | null;
  error: string | null;
}

interface MemorySecretState {
  reports: Map<string, { sealingKey: string; observedAt: Date; secrets: ObservedSecret[] }>;
  changes: MemoryChange[];
  lastId: number;
}

/** One shared state, so every store handed out sees the same Secrets. */
export function createMemoryRepositorySecrets(defaultNow: () => Date): (now?: () => Date) => RepositorySecrets {
  const state: MemorySecretState = { reports: new Map(), changes: [], lastId: 0 };

  return (now = defaultNow) => new MemoryRepositorySecrets(state, now);
}

export class MemoryRepositorySecrets implements RepositorySecrets {
  constructor(
    private readonly state: MemorySecretState,
    private readonly now: () => Date,
  ) {}

  async observe(clusterId: string, { sealingKey, secrets }: SecretReport): Promise<void> {
    const held = secrets.map((secret) => ({ name: secret.name, keys: sortedKeys(secret.keys), managed: secret.managed }));

    this.state.reports.set(clusterId, { sealingKey, observedAt: this.now(), secrets: held });
  }

  async sealingKeys(): Promise<{ clusterId: string; sealingKey: string }[]> {
    return this.clusterIds().map((clusterId) => ({ clusterId, sealingKey: this.state.reports.get(clusterId)!.sealingKey }));
  }

  async queue(changes: SecretChange[]): Promise<{ clusterId: string; id: string }[]> {
    const now = this.now();
    const oldest = now.getTime() - SECRET_CHANGE_KEPT_MS;

    this.state.changes = this.state.changes.filter((change) => change.createdAt.getTime() >= oldest);

    return changes.map((change) => {
      this.state.changes = this.state.changes.filter((held) => !(held.clusterId === change.clusterId && held.secret === change.secret && held.key === change.key));
      this.state.lastId += 1;
      const id = String(this.state.lastId);

      this.state.changes.push({ ...change, sealed: change.sealed ? { ...change.sealed } : null, id, createdAt: now, settledAt: null, error: null });

      return { clusterId: change.clusterId, id };
    });
  }

  async pending(clusterId: string): Promise<PendingSecretChange[]> {
    return this.state.changes
      .filter((change) => change.clusterId === clusterId && change.settledAt === null)
      .map(({ id, secret, repo, key, action, sealed, createdAt }) => ({ id, clusterId, secret, repo, key, action, sealed: sealed ? { ...sealed } : null, createdAt: new Date(createdAt) }));
  }

  async settle(clusterId: string, id: string, error?: string): Promise<boolean> {
    const change = this.state.changes.find((held) => held.id === id && held.clusterId === clusterId && held.settledAt === null);

    if (!change) return false;

    if (error === undefined) {
      this.state.changes = this.state.changes.filter((held) => held !== change);

      return true;
    }

    change.settledAt = this.now();
    change.error = error;
    change.sealed = null;

    return true;
  }

  async states(secret: string): Promise<ClusterSecretState[]> {
    return this.clusterIds().map((clusterId) => {
      const report = this.state.reports.get(clusterId)!;
      const held = report.secrets.find((candidate) => candidate.name === secret);
      const changes = this.state.changes.filter((change) => change.clusterId === clusterId && change.secret === secret);

      return {
        clusterId,
        observedAt: new Date(report.observedAt),
        held: held ? { name: held.name, keys: [...held.keys], managed: held.managed } : null,
        pending: changes.filter((change) => change.settledAt === null).map(({ id, key, action, createdAt }) => ({ id, key, action, createdAt: new Date(createdAt) })),
        failed: changes.filter((change) => change.settledAt !== null).map(({ id, key, action, error, settledAt }) => ({ id, key, action, error: error ?? "", settledAt: new Date(settledAt as Date) })),
      };
    });
  }

  private clusterIds(): string[] {
    return [...this.state.reports.keys()].sort(compareText);
  }
}
