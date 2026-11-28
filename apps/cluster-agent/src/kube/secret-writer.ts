// Adds or removes one key in a Kubernetes Secret, or replaces the keys under one prefix, without disturbing its other keys; ported from lore's KubeSecretKeyWriter. See ../../README.md.

import { isConflict } from "../lib/k8s-errors.js";
import { agentsNamespace, coreApi } from "./clients.js";

const MAX_CONFLICT_RETRIES = 4;

/** The last mutation queued for each Secret (`namespace/name`) in this process, shared by every writer, so two writers of one Secret queue behind each other too. */
const queues = new Map<string, Promise<void>>();

/** Runs `task` once every mutation queued for `secret` before it has settled, whether it succeeded or failed. */
function queued(secret: string, task: () => Promise<void>): Promise<void> {
  const run = (queues.get(secret) ?? Promise.resolve()).then(task);
  const settled = run.catch(() => undefined);

  queues.set(secret, settled);
  void settled.then(() => {
    if (queues.get(secret) === settled) queues.delete(secret);
  });

  return run;
}

export interface SecretKeyWriter {
  setKey(secret: string, key: string, value: string): Promise<void>;
  deleteKey(secret: string, key: string): Promise<void>;
  /** In one write: removes every key that starts with `prefix`, then sets `entries`. With no entries it only removes. */
  replaceKeys(secret: string, prefix: string, entries: Record<string, string>): Promise<void>;
}

/** The two Secret calls the writer makes; `metadata` carries `resourceVersion`, which is how the apiserver decides the optimistic-concurrency race. */
export interface SecretMutation {
  metadata?: { resourceVersion?: string };
  data?: Record<string, string>;
}

export interface NamespacedName {
  name: string;
  namespace: string;
}

export interface SecretReplacement extends NamespacedName {
  body: SecretMutation;
}

export interface SecretClient {
  readNamespacedSecret(args: NamespacedName): Promise<SecretMutation>;
  replaceNamespacedSecret(args: SecretReplacement): Promise<unknown>;
}

export type SecretClientFactory = () => SecretClient;

export class KubeSecretKeyWriter implements SecretKeyWriter {
  constructor(
    private readonly namespace: string = agentsNamespace(),
    private readonly core: SecretClientFactory = coreApi as unknown as SecretClientFactory,
  ) {}

  setKey(secret: string, key: string, value: string): Promise<void> {
    return this.mutate(secret, (entries) => {
      entries[key] = Buffer.from(value, "utf8").toString("base64");
    });
  }

  deleteKey(secret: string, key: string): Promise<void> {
    return this.mutate(secret, (entries) => {
      delete entries[key];
    });
  }

  replaceKeys(secret: string, prefix: string, entries: Record<string, string>): Promise<void> {
    return this.mutate(secret, (held) => {
      for (const key of Object.keys(held).filter((name) => name.startsWith(prefix))) delete held[key];
      for (const [key, value] of Object.entries(entries)) held[key] = Buffer.from(value, "utf8").toString("base64");
    });
  }

  // One mutation of a Secret at a time in this process: the visits of one claim tick are dispatched and aborted together, and their read-modify-replaces would otherwise spend each other's conflict retries.
  private mutate(
    secret: string,
    change: (data: Record<string, string>) => void,
  ): Promise<void> {
    return queued(`${this.namespace}/${secret}`, () => this.mutateWithRetry(secret, change));
  }

  // Retries the read-modify-replace on a conflict with a writer outside this process, so its key is never dropped.
  private async mutateWithRetry(
    secret: string,
    change: (data: Record<string, string>) => void,
  ): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const done = await this.attemptMutate(secret, change, attempt);

      if (done) return;
    }
  }

  // One read-modify-replace attempt; rereads every time, since a concurrent write bumps resourceVersion and retrying against a stale copy would drop whichever key the other writer had just added.
  private async attemptMutate(
    secret: string,
    change: (data: Record<string, string>) => void,
    attempt: number,
  ): Promise<boolean> {
    try {
      await this.replaceOnce(secret, change);

      return true;
    } catch (err) {
      if (isConflict(err) && attempt < MAX_CONFLICT_RETRIES) return false;
      throw err;
    }
  }

  private async replaceOnce(
    secret: string,
    change: (data: Record<string, string>) => void,
  ): Promise<void> {
    const core = this.core();
    const current = await core.readNamespacedSecret({
      name: secret,
      namespace: this.namespace,
    });
    const entries = (current.data ?? {}) as Record<string, string>;

    change(entries);
    current.data = entries;

    await core.replaceNamespacedSecret({
      name: secret,
      namespace: this.namespace,
      body: current,
    });
  }
}
