// The Secret of one repository in the agents' namespace, as the floor asks it changed: one key set, one key removed. This agent writes such a Secret and never reads one: its Role holds no get or list on Secrets, so what it is given cannot be turned into reading the namespace's other Secrets. A Secret it makes carries the label below, and the chart's admission policy lets it write only Secrets that do. See ../../README.md, "Making and changing a repository's Secret".

import { PatchStrategy, setHeaderOptions } from "@kubernetes/client-node";
import { isConflict, isMissing, statusOf } from "../lib/k8s-errors.js";
import { agentsNamespace, coreApi } from "./clients.js";

/** What every repository Secret's name starts with; `agent-secrets` itself, which holds the model keys, does not. */
export const REPOSITORY_SECRET_PREFIX = "agent-secrets-";
export const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
export const MANAGED_BY_FLOOR = "floor";
export const REPOSITORY_ANNOTATION = "floor.re-cinq.com/repository";

const HTTP_FORBIDDEN = 403;

/** A Secret as this writes it: whole when made, one key when patched, where null removes the key. */
export interface WrittenSecret {
  metadata?: { name: string; labels: Record<string, string>; annotations: Record<string, string> };
  type?: string;
  data: Record<string, string | null>;
}

/** The two Secret calls this makes. Neither reads. */
export interface RepositorySecretClient {
  patchNamespacedSecret(args: { name: string; namespace: string; body: WrittenSecret }, options?: unknown): Promise<unknown>;
  createNamespacedSecret(args: { namespace: string; body: WrittenSecret }): Promise<unknown>;
}

export interface KeyToSet {
  secret: string;
  repo: string;
  key: string;
  value: string;
}

export interface RepositorySecretStore {
  /** Sets one key, making the Secret when the namespace holds none. */
  setKey(change: KeyToSet): Promise<void>;
  /** Removes one key; nothing to do when the Secret is not there. */
  deleteKey(secret: string, key: string): Promise<void>;
}

export class KubeRepositorySecrets implements RepositorySecretStore {
  constructor(
    private readonly namespace: string = agentsNamespace(),
    private readonly core: () => RepositorySecretClient = coreApi as unknown as () => RepositorySecretClient,
  ) {}

  async setKey({ secret, repo, key, value }: KeyToSet): Promise<void> {
    const encodedByKey = { [key]: Buffer.from(value, "utf8").toString("base64") };

    if (await this.patch(secret, encodedByKey)) return;
    const made = await this.make(secret, repo, encodedByKey);

    // Another change made it in between: the key goes into that one.
    if (!made) await this.patch(secret, encodedByKey);
  }

  async deleteKey(secret: string, key: string): Promise<void> {
    await this.patch(secret, { [key]: null });
  }

  // A merge patch of the keys named, which leaves every other key as it is. False when the namespace holds no such Secret.
  private async patch(secret: string, encodedByKey: Record<string, string | null>): Promise<boolean> {
    if (!isRepositorySecret(secret)) throw new Error(`"${secret}" is no repository Secret: its name does not start with ${REPOSITORY_SECRET_PREFIX}`);

    return this.core()
      .patchNamespacedSecret({ name: secret, namespace: this.namespace, body: { data: encodedByKey } }, setHeaderOptions("Content-Type", PatchStrategy.MergePatch))
      .then(
        () => true,
        (err: unknown) => {
          if (isMissing(err)) return false;
          throw refusalOf(secret, err);
        },
      );
  }

  // False when a Secret of that name was made in the meantime.
  private async make(secret: string, repo: string, encodedByKey: Record<string, string>): Promise<boolean> {
    const metadata = { name: secret, labels: { [MANAGED_BY_LABEL]: MANAGED_BY_FLOOR }, annotations: { [REPOSITORY_ANNOTATION]: repo } };

    return this.core()
      .createNamespacedSecret({ namespace: this.namespace, body: { metadata, type: "Opaque", data: encodedByKey } })
      .then(
        () => true,
        (err: unknown) => {
          if (isConflict(err)) return false;
          throw refusalOf(secret, err);
        },
      );
  }
}

export function isRepositorySecret(name: string): boolean {
  return name.startsWith(REPOSITORY_SECRET_PREFIX) && name.length > REPOSITORY_SECRET_PREFIX.length;
}

// A 403 on a name this agent may write is the admission policy speaking: the Secret does not carry the floor's label.
function refusalOf(secret: string, err: unknown): unknown {
  return statusOf(err) === HTTP_FORBIDDEN ? new Error(`the cluster refused the change to ${secret}: it was made outside the floor, or the cluster's policy does not let the floor's agent write it`) : err;
}
