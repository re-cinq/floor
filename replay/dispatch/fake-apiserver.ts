// What one apiserver holds, by plural and name; a create of a name it holds is a conflict.
import type { CustomObjectsApi } from "@kubernetes/client-node";

const CONFLICT = 409;
const UNAVAILABLE = 503;

export class FakeApiserver {
  private readonly objects = new Set<string>();
  private refusing = false;

  readonly api = {
    createNamespacedCustomObject: async ({ plural, body }: { plural: string; body: { metadata?: { name?: string } } }) => {
      if (this.refusing) throw Object.assign(new Error("the apiserver is unavailable"), { code: UNAVAILABLE });
      const key = `${plural}/${body.metadata?.name}`;

      if (this.objects.has(key)) throw Object.assign(new Error("already exists"), { code: CONFLICT });
      this.objects.add(key);
    },
    deleteNamespacedCustomObject: async ({ plural, name }: { plural: string; name: string }) => {
      this.objects.delete(`${plural}/${name}`);
    },
  } as unknown as CustomObjectsApi;

  refuse(): void {
    this.refusing = true;
  }

  recover(): void {
    this.refusing = false;
  }

  agents(name: string): number {
    return this.objects.has(`agents/${name}`) ? 1 : 0;
  }
}
