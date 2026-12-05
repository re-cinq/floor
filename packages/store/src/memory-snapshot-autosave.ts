import { stringifyMemoryJson } from "./memory-json.js";
import { writeSnapshotText } from "./memory-snapshot.js";
import type { MemoryState, MemoryStores } from "./memory-stores.js";

export interface AutosaveOptions {
  file: string;
  delayMs: number;
  onSaved?: () => void;
  onError?: (error: unknown) => void;
}

export interface MemoryAutosave {
  stores: MemoryStores;
  flush(): Promise<void>;
  close(): Promise<void>;
}

export function persistMemoryStores(stores: MemoryStores, options: AutosaveOptions): MemoryAutosave {
  const saver = new DebouncedSaver(stores.state, options);
  const markDirty = (): void => saver.markDirty();
  const wrap = <Args extends unknown[], Instance extends object>(factory: (...args: Args) => Instance) => (...args: Args): Instance => markingDirty(factory(...args), markDirty);

  const wrapped: MemoryStores = {
    ...stores,
    events: wrap(stores.events),
    blobs: wrap(stores.blobs),
    records: wrap(stores.records),
    definitions: wrap(stores.definitions),
    runs: wrap(stores.runs),
    briefs: wrap(stores.briefs),
    journal: wrap(stores.journal),
    outside: wrap(stores.outside),
    schedules: wrap(stores.schedules),
    costs: wrap(stores.costs),
    clusters: wrap(stores.clusters),
  };

  return { stores: wrapped, flush: () => saver.flush(), close: () => saver.close() };
}

class DebouncedSaver {
  private lastSavedText: string;
  private timer: NodeJS.Timeout | null = null;
  private queue: Promise<void> = Promise.resolve();
  private isClosed = false;

  constructor(
    private readonly state: MemoryState,
    private readonly options: AutosaveOptions,
  ) {
    this.lastSavedText = stringifyMemoryJson(state);
  }

  markDirty(): void {
    if (this.isClosed || this.timer !== null) return;

    this.timer = setTimeout(() => {
      this.timer = null;
      void this.save();
    }, this.options.delayMs);
  }

  flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;

    return this.save();
  }

  async close(): Promise<void> {
    this.isClosed = true;
    await this.flush();
  }

  private save(): Promise<void> {
    this.queue = this.queue.then(() => this.writeIfChanged());

    return this.queue;
  }

  private async writeIfChanged(): Promise<void> {
    const text = stringifyMemoryJson(this.state);
    if (text === this.lastSavedText) return;

    await writeSnapshotText(this.options.file, text).then(
      () => {
        this.lastSavedText = text;
        this.options.onSaved?.();
      },
      (error: unknown) => this.options.onError?.(error),
    );
  }
}

/** Wraps a store instance so that each settled async call schedules a debounced save of the state. */
function markingDirty<Instance extends object>(instance: Instance, markDirty: () => void): Instance {
  const wrapped = Object.fromEntries(
    functionMembers(instance).map(([name, method]) => [
      name,
      (...args: unknown[]): unknown => {
        const result = method.apply(instance, args);
        void Promise.resolve(result).then(markDirty, markDirty);

        return result;
      },
    ]),
  );

  return wrapped as Instance;
}

type Method = (...args: unknown[]) => unknown;

/** Methods from the prototype chain plus own function fields, read without running getters. */
function functionMembers(instance: object): Array<[string, Method]> {
  const members = prototypeChain(instance)
    .reverse()
    .flatMap((owner) => Object.entries(Object.getOwnPropertyDescriptors(owner)))
    .filter(([name, descriptor]) => name !== "constructor" && typeof descriptor.value === "function")
    .map(([name, descriptor]): [string, Method] => [name, descriptor.value as Method]);

  return [...new Map(members)];
}

function prototypeChain(instance: object): object[] {
  const parent: object | null = Object.getPrototypeOf(instance);
  if (parent === null || parent === Object.prototype) return [instance];

  return [instance, ...prototypeChain(parent)];
}
