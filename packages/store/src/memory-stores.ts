// Every in-memory store wired to one shared state, so they see each other's writes the way the Postgres stores see one database.
import { DispatchBriefs, type BriefSource } from "./dispatch-brief.js";
import type { RunStore } from "./assembly-run-store.js";
import type { BlobStorage } from "./blobs.js";
import type { DefinitionCatalog } from "./definitions.js";
import type { EventQueue } from "./events.js";
import { MemoryBlobStorage, createMemoryBlobState, type MemoryBlobState } from "./memory-blobs.js";
import type { ClusterRegistry } from "./clusters.js";
import { MemoryClusterStore, createMemoryClusterState, type MemoryClusterState } from "./memory-clusters.js";
import { MemoryDefinitionCatalog, createMemoryDefinitionState, type MemoryDefinitionState } from "./memory-definitions.js";
import { MemoryEventStore, createMemoryEventState, type MemoryEventState } from "./memory-events.js";
import { namedBlobs } from "./memory-named-blobs.js";
import { MemoryJournalFeed, appendRecordsToJournal, appendToJournal, createMemoryJournalState, type MemoryJournalState } from "./memory-journal-feed.js";
import type { CostLedger } from "./costs.js";
import { MemoryCostLedger } from "./memory-costs.js";
import { OutsideEvents } from "./outside-events.js";
import { RunJournal } from "./run-journal.js";
import { SchedulesStore } from "./schedules.js";
import { MemoryRecordTrail, createMemoryRecordState, type MemoryRecordState } from "./memory-records.js";
import { MemoryRunNotifier } from "./memory-run-notifier.js";
import type { RunNotifier } from "./run-notifier.js";
import type { ReadinessProbe } from "./database-probe.js";
import type { Lease } from "./lease.js";
import { createMemoryLeaseSlot, memoryProbe } from "./memory-lease.js";
import { MemoryRunLock } from "./memory-run-lock.js";
import { createMemoryRunState, findRun, runOfVisit, settledAtOf, visitsOfRun, type MemoryRunState } from "./memory-run-state.js";
import { MemoryRunStore } from "./memory-run-store.js";
import { MemoryVisitHistory } from "./memory-visit-history.js";
import type { RecordTrail } from "./records.js";
import { createMemoryWorkerClaims } from "./memory-worker-claims.js";
import type { WorkerClaims } from "./worker-claims.js";
import { createMemoryRepositorySecrets } from "./memory-repository-secrets.js";
import type { RepositorySecrets } from "./repository-secrets.js";

/** All the data the in-memory stores hold, with Maps, Buffers and Dates inside; it is saved to disk through the snapshot codec, not bare JSON (the run lock lives outside it). */
export interface MemoryState {
  events: MemoryEventState;
  blobs: MemoryBlobState;
  records: MemoryRecordState;
  definitions: MemoryDefinitionState;
  runs: MemoryRunState;
  journal: MemoryJournalState;
  clusters: MemoryClusterState;
}

export interface MemoryStores {
  state: MemoryState;
  /** The clock every store reads unless it is given its own. */
  now: () => Date;
  clusters: (now?: () => Date) => ClusterRegistry;
  workerClaims: (now?: () => Date) => WorkerClaims;
  repositorySecrets: (now?: () => Date) => RepositorySecrets;
  events: (now?: () => Date) => EventQueue;
  blobs: () => BlobStorage;
  records: () => RecordTrail;
  definitions: () => DefinitionCatalog;
  runs: (now?: () => Date) => RunStore;
  briefs: () => BriefSource;
  journal: () => RunJournal;
  outside: () => OutsideEvents;
  schedules: () => SchedulesStore;
  costs: () => CostLedger;
  notifier: RunNotifier;
  acquireLease: () => Promise<Lease | null>;
  probe: ReadinessProbe;
}

export interface MemoryStoresDeps {
  /** The clock the stores read unless a store is given its own; defaults to the real one. */
  now?: () => Date;
  /** The data to start from, such as a loaded snapshot; defaults to a fresh empty state. */
  state?: MemoryState;
}

export function createMemoryState(): MemoryState {
  return {
    events: createMemoryEventState(),
    blobs: createMemoryBlobState(),
    records: createMemoryRecordState(),
    definitions: createMemoryDefinitionState(),
    runs: createMemoryRunState(),
    journal: createMemoryJournalState(),
    clusters: createMemoryClusterState(),
  };
}

export function createMemoryStores({
  now: defaultNow = () => new Date(),
  state = createMemoryState(),
}: MemoryStoresDeps = {}): MemoryStores {
  const runLock = new MemoryRunLock();
  const notifier = new MemoryRunNotifier();
  const events = (now = defaultNow) => new MemoryEventStore({ state: state.events, now, settledAt: (runId) => settledAtOf(state.runs, runId), reportedVisitIds: (runId) => visitsOfRun(state.runs, runId).filter((visit) => visit.report).map((visit) => visit.id), onDispatchChanged: (kind, runId, visitId) => findRun(state.runs, runId) && appendToJournal(state.journal, runId, { kind, visitId }, { enteredAt: now(), onEntered: notifier.entered }) });
  const blobs = () => new MemoryBlobStorage({ state: state.blobs, now: defaultNow, namedBlobs: () => namedBlobs({ runs: state.runs, records: state.records, definitions: state.definitions, blobs: state.blobs }) });
  const definitions = () => new MemoryDefinitionCatalog({ state: state.definitions, now: defaultNow });
  const records = () => new MemoryRecordTrail({ state: state.records, onAppended: (appended) => appendRecordsToJournal(state.journal, (visitId) => runOfVisit(state.runs, visitId), appended, { enteredAt: defaultNow(), onEntered: notifier.entered }) });
  const runs = (now = defaultNow) => new MemoryRunStore({ state: state.runs, lock: runLock, now, definitions: definitions(), events: events(now), blobs: blobs(), records: records(), journal: state.journal, onEntered: notifier.entered, eventState: state.events, recordState: state.records, clusterState: state.clusters });
  const briefs = () => new DispatchBriefs({ runs: runs(), definitions: definitions(), history: new MemoryVisitHistory(state.runs) });
  const journal = () => new RunJournal({ runs: runs(), feed: new MemoryJournalFeed({ journal: state.journal, records: state.records }) });
  const outside = () => new OutsideEvents({ runs: runs(), definitions: definitions(), events: events() });
  const schedules = () => new SchedulesStore({ definitions: definitions(), events: events(), now: defaultNow });
  const costs = () => new MemoryCostLedger({ runs: state.runs, records: state.records, definitions: state.definitions });
  const clusters = (now = defaultNow) => new MemoryClusterStore({ state: state.clusters, now, definitions: definitions(), events: events(now), eventState: state.events });

  return { state, now: defaultNow, events, blobs, records, definitions, runs, briefs, journal, outside, schedules, costs, clusters, workerClaims: createMemoryWorkerClaims(defaultNow), repositorySecrets: createMemoryRepositorySecrets(defaultNow), notifier, acquireLease: createMemoryLeaseSlot(), probe: memoryProbe };
}
