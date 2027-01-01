// The custom objects of one namespace, held in memory: the calls KubeAgentResourcesApi makes, and no more.
import type { CustomObjectsApi } from "@kubernetes/client-node";

interface Metadata {
  name: string;
  creationTimestamp?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}

interface StoredObject {
  metadata: Metadata;
}

interface Named {
  plural: string;
  name: string;
}

class MemoryCustomObjects {
  private readonly stored = new Map<string, StoredObject>();

  constructor(private readonly now: () => Date) {}

  async createNamespacedCustomObject({ plural, body }: { plural: string; body: StoredObject }): Promise<StoredObject> {
    const key = keyOf({ plural, name: body.metadata.name });

    if (this.stored.has(key)) throw Object.assign(new Error("already exists"), { code: 409 });
    this.stored.set(key, { ...body, metadata: { ...body.metadata, creationTimestamp: this.now().toISOString() } });

    return body;
  }

  async patchNamespacedCustomObject({ body, ...named }: Named & { body: { metadata: Partial<Metadata> } }): Promise<StoredObject> {
    const held = this.stored.get(keyOf(named))!;
    const { labels, annotations } = held.metadata;

    held.metadata = { ...held.metadata, labels: { ...labels, ...body.metadata.labels }, annotations: { ...annotations, ...body.metadata.annotations } };

    return held;
  }

  async listNamespacedCustomObject({ plural, labelSelector }: { plural: string; labelSelector?: string }): Promise<{ items: StoredObject[] }> {
    const ofPlural = [...this.stored].filter(([key]) => key.startsWith(`${plural}/`)).map(([, object]) => object);

    return { items: structuredClone(ofPlural.filter(({ metadata }) => isSelected(metadata, labelSelector))) };
  }

  async deleteNamespacedCustomObject(named: Named): Promise<void> {
    this.stored.delete(keyOf(named));
  }
}

/** The metadata of every object of one plural, as the namespace holds it. */
export async function metadataOf(api: CustomObjectsApi, plural: string): Promise<Metadata[]> {
  const { items: held } = (await api.listNamespacedCustomObject({ group: "", version: "", namespace: "", plural })) as { items: StoredObject[] };

  return held.map(({ metadata }) => metadata);
}

export function memoryCustomObjects(now: () => Date): CustomObjectsApi {
  return new MemoryCustomObjects(now) as unknown as CustomObjectsApi;
}

const keyOf = ({ plural, name }: Named) => `${plural}/${name}`;

function isSelected({ labels }: Metadata, labelSelector?: string): boolean {
  if (!labelSelector) return true;
  const [label = "", wanted] = labelSelector.split("=");

  return labels?.[label] === wanted;
}
