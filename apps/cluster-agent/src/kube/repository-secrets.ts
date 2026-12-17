// The Secret of one repository in the agents' namespace, as this cluster holds it and as the floor asks it changed: the keys it has, one key set, one key removed. A Secret this agent makes carries the label below; one that does not carry it was made by an operator or a sync, and is read and never written. See ../../README.md, "Where an agent's secrets come from".

import type { HeldRepositorySecret } from "@re-cinq/floor-contracts";
import { isConflict, isMissing } from "../lib/k8s-errors.js";
import { agentsNamespace, coreApi } from "./clients.js";

/** What every repository Secret's name starts with; `agent-secrets` itself, which holds the model keys, does not. */
export const REPOSITORY_SECRET_PREFIX = "agent-secrets-";
export const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
export const MANAGED_BY_FLOOR = "floor";
export const REPOSITORY_ANNOTATION = "floor.re-cinq.com/repository";

const MAX_CONFLICT_RETRIES = 4;

export interface HeldSecret {
  metadata?: { name?: string; resourceVersion?: string; labels?: Record<string, string>; annotations?: Record<string, string> };
  type?: string;
  data?: Record<string, string>;
}

/** The four Secret calls this makes. */
export interface RepositorySecretClient {
  listNamespacedSecret(args: { namespace: string }): Promise<{ items: HeldSecret[] }>;
  readNamespacedSecret(args: { name: string; namespace: string }): Promise<HeldSecret>;
  createNamespacedSecret(args: { namespace: string; body: HeldSecret }): Promise<unknown>;
  replaceNamespacedSecret(args: { name: string; namespace: string; body: HeldSecret }): Promise<unknown>;
}

export interface KeyToSet {
  secret: string;
  repo: string;
  key: string;
  value: string;
}

export interface RepositorySecretStore {
  /** Every repository Secret of the namespace with its keys, by name. */
  held(): Promise<HeldRepositorySecret[]>;
  /** Sets one key, making the Secret when the namespace holds none. */
  setKey(change: KeyToSet): Promise<void>;
  /** Removes one key; nothing to do when the Secret or the key is not there. */
  deleteKey(secret: string, key: string): Promise<void>;
}

export class KubeRepositorySecrets implements RepositorySecretStore {
  constructor(
    private readonly namespace: string = agentsNamespace(),
    private readonly core: () => RepositorySecretClient = coreApi as unknown as () => RepositorySecretClient,
  ) {}

  async held(): Promise<HeldRepositorySecret[]> {
    const { items: secrets } = await this.core().listNamespacedSecret({ namespace: this.namespace });
    const named = secrets.map((secret) => ({ secret, name: secret.metadata?.name ?? "" })).filter(({ name }) => isRepositorySecret(name));

    return named.map(({ secret, name }) => ({ name, keys: Object.keys(secret.data ?? {}).sort(), managed: isManaged(secret) }));
  }

  async setKey({ secret, repo, key, value }: KeyToSet): Promise<void> {
    const encoded = Buffer.from(value, "utf8").toString("base64");

    await this.change(secret, (current) => (current ? withKeys(current, { ...current.data, [key]: encoded }) : madeFor(secret, repo, { [key]: encoded })));
  }

  async deleteKey(secret: string, key: string): Promise<void> {
    await this.change(secret, (current) => {
      if (!current?.data || !(key in current.data)) return null;

      return withKeys(current, Object.fromEntries(Object.entries(current.data).filter(([held]) => held !== key)));
    });
  }

  // Read, change, write, and once more from the read when another writer got in between, so its key is never dropped.
  private async change(secret: string, next: (current: HeldSecret | null) => HeldSecret | null): Promise<void> {
    if (!isRepositorySecret(secret)) throw new Error(`"${secret}" is no repository Secret: its name does not start with ${REPOSITORY_SECRET_PREFIX}`);

    for (let attempt = 0; ; attempt++) {
      const lost = await this.changeOnce(secret, next).then(
        () => false,
        (err: unknown) => {
          if (isConflict(err) && attempt < MAX_CONFLICT_RETRIES) return true;
          throw err;
        },
      );

      if (!lost) return;
    }
  }

  private async changeOnce(secret: string, next: (current: HeldSecret | null) => HeldSecret | null): Promise<void> {
    const current = await this.read(secret);

    if (current && !isManaged(current)) throw new Error(`the Secret ${secret} was made outside the floor: change it where it was made`);
    const wanted = next(current);

    if (!wanted) return;
    if (current) await this.core().replaceNamespacedSecret({ name: secret, namespace: this.namespace, body: wanted });
    if (!current) await this.core().createNamespacedSecret({ namespace: this.namespace, body: wanted });
  }

  private async read(secret: string): Promise<HeldSecret | null> {
    return this.core()
      .readNamespacedSecret({ name: secret, namespace: this.namespace })
      .catch((err: unknown) => {
        if (isMissing(err)) return null;
        throw err;
      });
  }
}

export function isRepositorySecret(name: string): boolean {
  return name.startsWith(REPOSITORY_SECRET_PREFIX) && name.length > REPOSITORY_SECRET_PREFIX.length;
}

function isManaged(secret: HeldSecret): boolean {
  const labels = secret.metadata?.labels ?? {};

  return labels[MANAGED_BY_LABEL] === MANAGED_BY_FLOOR;
}

function withKeys(current: HeldSecret, encodedByKey: Record<string, string>): HeldSecret {
  return { ...current, data: encodedByKey };
}

function madeFor(secret: string, repo: string, encodedByKey: Record<string, string>): HeldSecret {
  return { metadata: { name: secret, labels: { [MANAGED_BY_LABEL]: MANAGED_BY_FLOOR }, annotations: { [REPOSITORY_ANNOTATION]: repo } }, type: "Opaque", data: encodedByKey };
}
