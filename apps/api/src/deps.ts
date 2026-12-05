// Everything a route handler needs: the stores, and the config values auth and token-minting read.
import {
  acquireLease,
  AssemblyRunStore,
  BlobsStore,
  type BlobStorage,
  ClusterStore,
  type ClusterRegistry,
  type CostLedger,
  CostsStore,
  DatabaseProbe,
  DefinitionsStore,
  type DefinitionCatalog,
  DispatchBriefs,
  type BriefSource,
  EventStore,
  type EventQueue,
  OutsideEvents,
  PgJournalFeed,
  PgRunNotifier,
  PgVisitHistory,
  RecordsStore,
  type RunStore,
  type RecordTrail,
  RunJournal,
  SchedulesStore,
  type Lease,
  type PgPool,
  type ReadinessProbe,
  type RunNotifier,
} from "@floor/store";
import type { Config } from "./config.js";

export interface Deps {
  config: Config;
  now: () => Date;
  runs: RunStore;
  definitions: DefinitionCatalog;
  clusters: ClusterRegistry;
  events: EventQueue;
  blobs: BlobStorage;
  records: RecordTrail;
  briefs: BriefSource;
  outside: OutsideEvents;
  costs: CostLedger;
  schedules: SchedulesStore;
  journal: RunJournal;
  /** Holds a connection of its own once somebody watches a run: close it when the floor stops. */
  notifier: RunNotifier;
  /** Takes the one lease that lets a single floor instance run the loop; null while another instance holds it. */
  acquireLease: () => Promise<Lease | null>;
  /** Answers /readyz on a connection of its own: close it when the floor stops. */
  databaseProbe: ReadinessProbe;
}

export function buildDeps(pool: PgPool, config: Config, now: () => Date = () => new Date()): Deps {
  const runs = new AssemblyRunStore({ pool, now });
  const definitions = new DefinitionsStore({ connection: pool });
  const events = new EventStore({ connection: pool, now });

  return {
    config,
    now,
    runs,
    definitions,
    clusters: new ClusterStore({ pool, now }),
    outside: new OutsideEvents({ runs, definitions, events }),
    events,
    blobs: new BlobsStore({ connection: pool }),
    records: new RecordsStore({ pool }),
    briefs: new DispatchBriefs({ runs, definitions, history: new PgVisitHistory(pool) }),
    costs: new CostsStore({ connection: pool }),
    schedules: new SchedulesStore({ definitions, events, now }),
    journal: new RunJournal({ runs, feed: new PgJournalFeed(pool) }),
    acquireLease: () => acquireLease(pool, config.leaseKey),
    databaseProbe: new DatabaseProbe(config.databaseUrl),
    notifier: new PgRunNotifier({ connectionString: config.databaseUrl, onError: (error) => console.error("floor live channel: lost its listening connection", error) }),
  };
}
