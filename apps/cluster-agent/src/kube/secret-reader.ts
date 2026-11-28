// Reads the keys of one Kubernetes Secret, decoded. Beside ./secret-writer.ts, which writes them: the claim loop reads back the visit token it wrote at dispatch.

import { agentsNamespace, coreApi } from "./clients.js";

export interface SecretKeyReader {
  /** Every key of the Secret with its value as text. */
  readKeys(secret: string): Promise<Record<string, string>>;
}

export interface ReadableSecrets {
  readNamespacedSecret(args: { name: string; namespace: string }): Promise<{ data?: Record<string, string> }>;
}

export class KubeSecretKeyReader implements SecretKeyReader {
  constructor(
    private readonly namespace: string = agentsNamespace(),
    private readonly core: () => ReadableSecrets = coreApi as unknown as () => ReadableSecrets,
  ) {}

  async readKeys(secret: string): Promise<Record<string, string>> {
    const held = await this.core().readNamespacedSecret({ name: secret, namespace: this.namespace });
    const encoded = Object.entries(held.data ?? {});

    return Object.fromEntries(encoded.map(([key, value]) => [key, Buffer.from(value, "base64").toString("utf8")]));
  }
}
