// An in-memory Kubernetes for one namespace: custom objects, Secrets and ConfigMaps, answered as CustomObjectsApi and CoreV1Api answer the calls the cluster agent makes.
import { deferred } from "./deferred.js";
import { asStored, kubeError, mergePatched, selected, type KubeObject } from "./kube-objects.js";

const NOT_FOUND = 404;
const CONFLICT = 409;

export interface HeldCreate {
  /** Resolves when the create is there and waits. */
  reached: Promise<void>;
  release: () => void;
}

interface CreateHold {
  plural: string;
  skip: number;
  reached: () => void;
  gate: Promise<void>;
}

export type KubeVerb = "create" | "get" | "list" | "patch" | "replace" | "delete";

interface Named {
  namespace: string;
  name: string;
}

interface Collection {
  namespace: string;
  plural: string;
}

type One = Collection & { name: string };

export class MemoryKube {
  private readonly objects = new Map<string, Map<string, KubeObject>>();
  private readonly refusals = new Map<string, number>();
  private version = 0;
  private latest = 0;
  private readonly holds: CreateHold[] = [];

  constructor(
    private readonly now: () => number,
    readonly namespace = "floor-agents",
  ) {}

  /** Every object of one kind, by its plural: "agents", "stations", "agentdefinitions", "secrets", "configmaps". */
  all(plural: string): KubeObject[] {
    return [...this.collection(plural).values()].map((object) => structuredClone(object));
  }

  find(plural: string, name: string): KubeObject | undefined {
    return this.all(plural).find((object) => object.metadata.name === name);
  }

  /** Writes an object as a person or another program would, past every check. */
  put(plural: string, object: KubeObject): void {
    const metadata = { creationTimestamp: this.timestamp(), ...object.metadata, resourceVersion: String(++this.version) };

    this.collection(plural).set(metadata.name, asStored({ ...object, metadata }));
  }

  /** Moves one object's creation back: the object is that much older, and nothing else is. */
  age(plural: string, name: string, byMs: number): void {
    const { metadata } = this.held(plural, name);

    metadata.creationTimestamp = new Date(Date.parse(metadata.creationTimestamp!) - byMs).toISOString();
  }

  setStatus(plural: string, name: string, status: Record<string, unknown>): void {
    this.held(plural, name).status = status;
  }

  putSecret(name: string, values: Record<string, string>): void {
    this.put("secrets", { metadata: { name }, type: "Opaque", data: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Buffer.from(value).toString("base64")])) });
  }

  /** The Secret's values as text; empty when there is no such Secret. */
  secret(name: string): Record<string, string> {
    const encoded = this.find("secrets", name)?.data ?? {};

    return Object.fromEntries(Object.entries(encoded).map(([key, value]) => [key, Buffer.from(value, "base64").toString("utf8")]));
  }

  /** From now on every such call is refused with this status, until allowed again. */
  refuse(verb: KubeVerb, plural: string, code: number): void {
    this.refusals.set(`${verb} ${plural}`, code);
  }

  allow(verb: KubeVerb, plural: string): void {
    this.refusals.delete(`${verb} ${plural}`);
  }

  /** Makes a create of this kind wait: the one after `skip` others. The caller of the create waits until it is released. */
  holdCreate(plural: string, skip = 0): HeldCreate {
    const reached = deferred();
    const gate = deferred();

    this.holds.push({ plural, skip, reached: reached.resolve, gate: gate.promise });

    return { reached: reached.promise, release: gate.resolve };
  }

  readonly customObjects = {
    createNamespacedCustomObject: async ({ plural, body }: Collection & { body: object }) => {
      await this.waited(plural);

      return this.create(plural, body as KubeObject);
    },
    getNamespacedCustomObject: async ({ plural, name }: One) => this.get(plural, name),
    listNamespacedCustomObject: async ({ plural, labelSelector }: Collection & { labelSelector?: string }) => ({ items: this.list(plural, labelSelector) }),
    patchNamespacedCustomObject: async ({ plural, name, body }: One & { body: object }) => this.patch(plural, name, body),
    replaceNamespacedCustomObject: async ({ plural, name, body }: One & { body: object }) => this.replace(plural, name, body as KubeObject),
    deleteNamespacedCustomObject: async ({ plural, name }: One) => this.delete(plural, name),
  };

  readonly core = {
    createNamespacedSecret: async ({ body }: { namespace: string; body: object }) => this.create("secrets", body as KubeObject),
    readNamespacedSecret: async ({ name }: Named) => this.get("secrets", name),
    replaceNamespacedSecret: async ({ name, body }: Named & { body: object }) => this.replace("secrets", name, { ...this.get("secrets", name), ...(body as KubeObject) }),
    patchNamespacedSecret: async ({ name, body }: Named & { body: object }) => this.patch("secrets", name, body),
    readNamespacedConfigMap: async ({ name }: Named) => this.get("configmaps", name),
  };

  private async waited(plural: string): Promise<void> {
    const hold = this.holds.find((each) => each.plural === plural);

    if (!hold) return;
    if (hold.skip-- > 0) return;
    this.holds.splice(this.holds.indexOf(hold), 1);
    hold.reached();
    await hold.gate;
  }

  private create(plural: string, body: KubeObject): KubeObject {
    this.permit("create", plural);
    const { name } = body.metadata;

    if (this.collection(plural).has(name)) throw kubeError(CONFLICT, `${plural} "${name}" already exists`);
    this.put(plural, { ...body, metadata: { ...body.metadata, creationTimestamp: this.timestamp() } });

    return this.find(plural, name)!;
  }

  private get(plural: string, name: string): KubeObject {
    this.permit("get", plural);

    return structuredClone(this.held(plural, name));
  }

  private list(plural: string, labelSelector?: string): KubeObject[] {
    this.permit("list", plural);

    return this.all(plural).filter((object) => selected(object.metadata.labels, labelSelector));
  }

  private patch(plural: string, name: string, patch: object): KubeObject {
    this.permit("patch", plural);
    const patched = mergePatched(this.held(plural, name), asStored(patch)) as KubeObject;

    this.put(plural, patched);

    return this.find(plural, name)!;
  }

  private replace(plural: string, name: string, body: KubeObject): KubeObject {
    this.permit("replace", plural);
    const { metadata } = this.held(plural, name);
    const given = body.metadata.resourceVersion;

    if (given && given !== metadata.resourceVersion) throw kubeError(CONFLICT, `the object ${plural} "${name}" has been modified`);
    this.put(plural, { ...body, metadata: { ...body.metadata, name, creationTimestamp: metadata.creationTimestamp } });

    return this.find(plural, name)!;
  }

  private delete(plural: string, name: string): object {
    this.permit("delete", plural);
    this.held(plural, name);
    this.collection(plural).delete(name);

    return { kind: "Status", status: "Success" };
  }

  private held(plural: string, name: string): KubeObject {
    const object = this.collection(plural).get(name);

    if (!object) throw kubeError(NOT_FOUND, `${plural} "${name}" not found`);

    return object;
  }

  private permit(verb: KubeVerb, plural: string): void {
    const code = this.refusals.get(`${verb} ${plural}`);

    if (code) throw kubeError(code, `${verb} ${plural} is refused`);
  }

  /** The time of the replay, but never the same instant twice, as what happens in a cluster one after another. */
  nextInstant(): Date {
    this.latest = Math.max(this.now(), this.latest + 1);

    return new Date(this.latest);
  }

  private collection(plural: string): Map<string, KubeObject> {
    const collection = this.objects.get(plural) ?? new Map<string, KubeObject>();

    this.objects.set(plural, collection);

    return collection;
  }

  private timestamp(): string {
    return this.nextInstant().toISOString();
  }
}
