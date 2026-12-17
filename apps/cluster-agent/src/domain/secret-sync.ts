// What the cluster agent does about its repositories' Secrets between claim ticks: it tells the floor which key values are sealed for and which Secrets it holds, and makes the changes the floor has queued for it. A change always settles, as made or as failed with a reason a person can act on, so none is tried twice. See ../../README.md, "Where an agent's secrets come from".

import type { RepositorySecretsApi } from "@re-cinq/floor-client";
import type { RepositorySecretChange } from "@re-cinq/floor-contracts";
import type { RepositorySecretStore } from "../kube/repository-secrets.js";
import type { SealingKeys } from "./sealing.js";

export interface SecretSyncDeps {
  clusterId: string;
  floor: Pick<RepositorySecretsApi, "report" | "changes" | "settle">;
  keys: SealingKeys;
  store: RepositorySecretStore;
  /** Epoch ms. */
  now: () => number;
}

export interface SecretSync {
  /** One round: report when due, then make every queued change. Rejects only when the floor or the cluster's listing could not be reached. */
  tick(): Promise<void>;
}

/** Well inside the floor's CLUSTER_LIVE_MINUTES, like the register tick. */
const REPORT_EVERY_MS = 60_000;
/** How long a person waits, at most, for a change they made to reach the cluster. */
const SYNC_EVERY_MS = 5_000;
/** A reason is for a person to read on one line; an apiserver's answer can run far longer. */
const MAX_REASON_LENGTH = 300;

export function createSecretSync(deps: SecretSyncDeps): SecretSync {
  let reportedAt: number | null = null;

  async function report(): Promise<void> {
    await deps.floor.report(deps.clusterId, { sealingKey: deps.keys.sealingKey, secrets: await deps.store.held() });
    reportedAt = deps.now();
  }

  return {
    async tick() {
      if (reportedAt === null || deps.now() - reportedAt >= REPORT_EVERY_MS) await report();
      const changes = await deps.floor.changes(deps.clusterId);

      for (const change of changes) await deps.floor.settle(deps.clusterId, change.id, await failureOf(deps, change));
      if (changes.length > 0) await report();
    },
  };
}

// Undefined when the change was made; otherwise why not.
async function failureOf(deps: SecretSyncDeps, change: RepositorySecretChange): Promise<string | undefined> {
  if (change.action === "delete") return triedTo(() => deps.store.deleteKey(change.secret, change.key));
  const value = valueOf(deps, change);

  if ("error" in value) return value.error;

  return triedTo(() => deps.store.setKey({ secret: change.secret, repo: change.repo, key: change.key, value: value.opened }));
}

// The reason is this agent's own, never the cipher's: what a failed open says is no use to a person, and is kept out of the floor's records.
function valueOf({ clusterId, keys }: SecretSyncDeps, { secret, key, sealed }: RepositorySecretChange): { opened: string } | { error: string } {
  if (!sealed) return { error: "a set carries no sealed value" };
  if (sealed.keyId !== keys.keyId) return { error: "sealed for a key this agent no longer holds, since it restarted: set the secret again" };

  try {
    return { opened: keys.open(sealed, { clusterId, secret, key }) };
  } catch {
    return { error: "the sealed value could not be opened: set the secret again" };
  }
}

async function triedTo(change: () => Promise<void>): Promise<string | undefined> {
  return change().then(
    () => undefined,
    (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, MAX_REASON_LENGTH),
  );
}

export interface SecretSyncLoopDeps {
  sync: SecretSync;
  running: () => boolean;
  sleep: (delayMs: number) => Promise<void>;
  /** Told of a round that could not reach the floor or the cluster; the loop goes on. */
  onError: (error: unknown) => void;
  everyMs?: number;
}

/** Rounds until stopped, a rest between each; a round that fails is reported and the next one tried. */
export async function runSecretSyncLoop({ sync, running, sleep, onError, everyMs = SYNC_EVERY_MS }: SecretSyncLoopDeps): Promise<void> {
  while (running()) {
    await sync.tick().catch(onError);
    await sleep(everyMs);
  }
}
