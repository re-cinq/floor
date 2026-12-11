// The versioned definitions in memory, for runs with no database: its behaviour mirrors the SQL in definitions.ts and changes with it.

import { definitionHash } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog, DefinitionKind, DefinitionRow, PutResult } from "./definitions.js";
import { toJsonForm } from "./json-form.js";
import { compareText } from "./memory-collation.js";

export interface MemoryDefinitionState {
  /** Each id of a kind has its own versions, oldest first: the last is the id's newest, and bringing one to the front moves it to the end. */
  histories: Map<string, DefinitionRow<unknown>[]>;
}

export function createMemoryDefinitionState(): MemoryDefinitionState {
  return { histories: new Map() };
}

/** The hashes the files of every line version name. */
export function blobsNamedByLines(state: MemoryDefinitionState): string[] {
  return [...state.histories.values()].flat().filter(({ kind }) => kind === "line" || kind === "repo_line").flatMap(({ body }) => Object.values((body as { files?: Record<string, string> }).files ?? {}));
}

export interface MemoryDefinitionCatalogDeps {
  state: MemoryDefinitionState;
  now: () => Date;
}

export class MemoryDefinitionCatalog implements DefinitionCatalog {
  constructor(private readonly deps: MemoryDefinitionCatalogDeps) {}

  async put<Body>(kind: DefinitionKind, id: string, body: Body, createdBy?: string): Promise<PutResult> {
    const hash = definitionHash(body);
    const storedBody = toJsonForm(body);
    const history = this.historyOf(kind, id);
    const existing = history.find((version) => version.hash === hash);

    if (!existing) {
      this.openHistory(kind, id).push({ kind, id, hash, body: storedBody, archivedAt: null, createdBy: createdBy ?? null, createdAt: this.deps.now() });

      return { hash, created: true };
    }

    const created = existing.archivedAt !== null || history.slice(history.indexOf(existing) + 1).some(isLive);

    existing.body = storedBody;

    if (created) this.bringToFront(history, existing);

    return { hash, created };
  }

  async latest<Body>(kind: DefinitionKind, id: string): Promise<DefinitionRow<Body> | null> {
    return copyOut(newestLive(this.historyOf(kind, id)) ?? null);
  }

  async byHash<Body>(kind: DefinitionKind, id: string, hash: string): Promise<DefinitionRow<Body> | null> {
    return copyOut(this.historyOf(kind, id).find((version) => version.hash === hash) ?? null);
  }

  async byHashOnly<Body>(kind: DefinitionKind, hash: string): Promise<DefinitionRow<Body> | null> {
    const versions = this.historiesOf(kind).flat();

    return copyOut(versions.find((version) => version.hash === hash) ?? null);
  }

  async listLatest<Body>(kind: DefinitionKind, id?: string): Promise<DefinitionRow<Body>[]> {
    return copyOut(this.latestLive(kind).filter((version) => id === undefined || version.id === id));
  }

  async linesStartedBy<Body>(eventName: string): Promise<DefinitionRow<Body>[]> {
    return copyOut(this.latestLive("line").filter((version) => startsOn(version.body, eventName)));
  }

  async versions<Body>(kind: DefinitionKind, id: string): Promise<DefinitionRow<Body>[]> {
    return copyOut([...this.historyOf(kind, id)].reverse());
  }

  async archive(kind: DefinitionKind, id: string): Promise<void> {
    for (const version of this.historyOf(kind, id)) version.archivedAt ??= this.deps.now();
  }

  /** The stored versions of an id, oldest first, empty when it has none; reads never write state. Not copies, so never hand them out. */
  private historyOf(kind: DefinitionKind, id: string): DefinitionRow<unknown>[] {
    return this.deps.state.histories.get(historyKey(kind, id)) ?? [];
  }

  /** The versions a new one is added to, created on the id's first put. */
  private openHistory(kind: DefinitionKind, id: string): DefinitionRow<unknown>[] {
    const existing = this.historyOf(kind, id);

    if (existing.length > 0) return existing;

    const created: DefinitionRow<unknown>[] = [];

    this.deps.state.histories.set(historyKey(kind, id), created);

    return created;
  }

  /** The history of every id of the kind, ordered by id. */
  private historiesOf(kind: DefinitionKind): DefinitionRow<unknown>[][] {
    const prefix = historyKey(kind, "");
    const keys = [...this.deps.state.histories.keys()].filter((key) => key.startsWith(prefix));
    const idOf = (key: string): string => key.slice(prefix.length);

    return keys.sort((left, right) => compareText(idOf(left), idOf(right))).map((key) => this.deps.state.histories.get(key)!);
  }

  /** The newest live version of each id of the kind. */
  private latestLive(kind: DefinitionKind): DefinitionRow<unknown>[] {
    return this.historiesOf(kind).flatMap((history) => newestLive(history) ?? []);
  }

  private bringToFront(history: DefinitionRow<unknown>[], version: DefinitionRow<unknown>): void {
    history.splice(history.indexOf(version), 1);
    history.push(version);
    version.createdAt = this.deps.now();
    version.archivedAt = null;
  }
}

/** The kind comes first and holds no colon, so no id can make two pairs share a key, and the kind's prefix selects exactly its ids. */
function historyKey(kind: DefinitionKind, id: string): string {
  return `${kind}:${id}`;
}

function newestLive(history: DefinitionRow<unknown>[]): DefinitionRow<unknown> | undefined {
  return history.findLast(isLive);
}

/** Readers hand back copies, so callers cannot change what is stored. */
function copyOut<Result>(stored: unknown): Result {
  return structuredClone(stored) as Result;
}

function isLive(version: DefinitionRow<unknown>): boolean {
  return version.archivedAt === null;
}

function startsOn(body: unknown, eventName: string): boolean {
  const events = (body as { start?: { on?: string[] } }).start?.on;

  return events?.includes(eventName) ?? false;
}
