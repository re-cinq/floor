// Every in-memory store wired to one shared state, so they see each other's writes the way the Postgres stores see one database.
import { DispatchBriefs, type BriefSource } from "./dispatch-brief.js";
import type { RunStore } from "./assembly-run-store.js";
import type { BlobStorage } from "./blobs.js";
import type { DefinitionCatalog } from "./definitions.js";
import type { EventQueue } from "./events.js";
import { MemoryBlobStorage, createMemoryBlobState, type MemoryBlobState } from "./memory-blobs.js";
import { MemoryDefinitionCatalog, createMemoryDefinitionState, type MemoryDefinitionState } from "./memory-definitions.js";
import { MemoryEventStore, createMemoryEventState, type MemoryEventState } from "./memory-events.js";
import { namedBlobs } from "./memory-named-blobs.js";
import { MemoryRecordTrail, createMemoryRecordState, type MemoryRecordState } from "./memory-records.js";
import { MemoryRunLock } from "./memory-run-lock.js";
import { createMemoryRunState, settledAtOf, type MemoryRunState } from "./memory-run-state.js";
import { MemoryRunStore } from "./memory-run-store.js";
import { MemoryVisitHistory } from "./memory-visit-history.js";
import type { RecordTrail } from "./records.js";

/** All the data the in-memory stores hold; plain and JSON-able (the run lock lives outside it). */
export interface MemoryState {
  events: MemoryEventState;
  blobs: MemoryBlobState;
  records: MemoryRecordState;
  definitions: MemoryDefinitionState;
  runs: MemoryRunState;
}

export interface MemoryStores {
  state: MemoryState;
  events: (now?: () => Date) => EventQueue;
  blobs: () => BlobStorage;
  records: () => RecordTrail;
  definitions: () => DefinitionCatalog;
  runs: (now?: () => Date) => RunStore;
  briefs: () => BriefSource;
}

export interface MemoryStoresDeps {
  /** The clock the stores read unless a store is given its own; defaults to the real one. */
  now?: () => Date;
}

export function createMemoryStores({ now: defaultNow = () => new Date() }: MemoryStoresDeps = {}): MemoryStores {
  const state: MemoryState = {
    events: createMemoryEventState(),
    blobs: createMemoryBlobState(),
    records: createMemoryRecordState(),
    definitions: createMemoryDefinitionState(),
    runs: createMemoryRunState(),
  };
  const runLock = new MemoryRunLock();
  const events = (now = defaultNow) => new MemoryEventStore({ state: state.events, now, settledAt: (runId) => settledAtOf(state.runs, runId) });
  const blobs = () => new MemoryBlobStorage({ state: state.blobs, now: defaultNow, namedBlobs: () => namedBlobs({ runs: state.runs, records: state.records, definitions: state.definitions }) });
  const definitions = () => new MemoryDefinitionCatalog({ state: state.definitions, now: defaultNow });
  const records = () => new MemoryRecordTrail({ state: state.records });
  const runs = (now = defaultNow) => new MemoryRunStore({ state: state.runs, lock: runLock, now, definitions: definitions(), events: events(now), blobs: blobs(), records: records() });
  const briefs = () => new DispatchBriefs({ runs: runs(), definitions: definitions(), history: new MemoryVisitHistory(state.runs) });

  return { state, events, blobs, records, definitions, runs, briefs };
}
