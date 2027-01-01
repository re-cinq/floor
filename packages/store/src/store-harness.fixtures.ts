// The store implementations a shared suite runs over. A shared suite seeds and checks only through store methods; what differs per backend (open, reset, close) lives here.
import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import { AssemblyRunStore, type RunStore } from "./assembly-run-store.js";
import { BlobsStore, type BlobStorage } from "./blobs.js";
import { PgRepositorySecrets, type RepositorySecrets } from "./repository-secrets.js";
import { AGENT_DEFINITION_CHANGED, ClusterStore, type ClusterRegistry } from "./clusters.js";
import { CostsStore, type CostLedger } from "./costs.js";
import { DefinitionsStore, type DefinitionCatalog } from "./definitions.js";
import { DispatchBriefs, type BriefSource } from "./dispatch-brief.js";
import { EventStore, type EventQueue } from "./events.js";
import { createMemoryStores, type MemoryStores } from "./memory-stores.js";
import { PgJournalFeed, type JournalFeed } from "./journal-feed.js";
import { MemoryJournalFeed } from "./memory-journal-feed.js";
import { OutsideEvents } from "./outside-events.js";
import { RunJournal } from "./run-journal.js";
import { PgRunNotifier, type RunNotifier } from "./run-notifier.js";
import { connectionString } from "./pg-test-pool.js";
import { SchedulesStore } from "./schedules.js";
import { PgVisitHistory } from "./visit-history.js";
import type { PgPool } from "./pg.js";
import { RecordsStore, type RecordTrail } from "./records.js";
import { openTestPool, testsOnPostgres } from "./test-database.js";
import { PgWorkerClaims, type WorkerClaims } from "./worker-claims.js";

export const FIXED_NOW = new Date("2026-01-01T00:00:00Z");

const RUN_ID_SEQUENCE_DIGITS = 12;

/** The stores beyond the event queue, which every implementation offers; one that does not yet offer a store leaves it out. */
interface OptionalStores {
  runs: (now?: () => Date) => RunStore;
  definitions: () => DefinitionCatalog;
  blobs: () => BlobStorage;
  records: () => RecordTrail;
  briefs: () => BriefSource;
  journal: () => RunJournal;
  journalFeed: () => JournalFeed;
  outside: () => OutsideEvents;
  schedules: () => SchedulesStore;
  costs: () => CostLedger;
  clusters: (now?: () => Date) => ClusterRegistry;
  workerClaims: (now?: () => Date) => WorkerClaims;
  repositorySecrets: (now?: () => Date) => RepositorySecrets;
  notifier: () => RunNotifier;
}

export type StoreName = keyof OptionalStores;

export interface StoreHarness extends Partial<OptionalStores> {
  name: string;
  open: () => Promise<void>;
  reset: () => Promise<void>;
  close: () => Promise<void>;
  events: (now?: () => Date) => EventQueue;
  /** Leaves on the visit's row only what a floor wrote before it recorded the items of the needs: the texts. */
  keepOnlyNeedTexts: (visitId: string) => Promise<void>;
}

export type StoreHarnessWith<Needs extends StoreName> = StoreHarness & Required<Pick<OptionalStores, Needs>>;

const EVERY_TABLE = "events, assembly_runs, definitions, blobs, station_run_records, clusters, worker_claims, cluster_secret_reports, cluster_repository_secrets, repository_secret_changes";

function createPostgresHarness(): StoreHarness {
  let pool: PgPool;
  const notifiers = trackedNotifiers();
  const runs = (now: () => Date = () => FIXED_NOW) => new AssemblyRunStore({ pool, now });
  const definitions = () => new DefinitionsStore({ connection: pool });
  const events = (now: () => Date = () => FIXED_NOW) => new EventStore({ connection: pool, now });

  return {
    name: "postgres",
    open: async () => void (pool = await openTestPool()),
    reset: async () => void (await notifiers.closeAll().then(() => pool.query(`truncate ${EVERY_TABLE} restart identity cascade`))),
    close: () => notifiers.closeAll().then(() => pool.end()),
    events,
    keepOnlyNeedTexts: (visitId) => keepOnlyNeedTextsInRow(pool, visitId),
    runs,
    definitions,
    blobs: () => new BlobsStore({ connection: pool, now: () => FIXED_NOW }),
    records: () => new RecordsStore({ pool }),
    briefs: () => new DispatchBriefs({ runs: runs(), definitions: definitions(), history: new PgVisitHistory(pool) }),
    journal: () => new RunJournal({ runs: runs(), feed: new PgJournalFeed(pool) }),
    journalFeed: () => new PgJournalFeed(pool),
    outside: () => new OutsideEvents({ runs: runs(), definitions: definitions(), events: events() }),
    schedules: () => new SchedulesStore({ definitions: definitions(), events: events(), now: () => FIXED_NOW }),
    costs: () => new CostsStore({ connection: pool }),
    clusters: (now = () => FIXED_NOW) => new ClusterStore({ pool, now }),
    workerClaims: (now = () => FIXED_NOW) => new PgWorkerClaims({ pool, now }),
    repositorySecrets: (now = () => FIXED_NOW) => new PgRepositorySecrets({ pool, now }),
    notifier: notifiers.open,
  };
}

async function keepOnlyNeedTextsInRow(pool: PgPool, visitId: string): Promise<void> {
  await pool.query(
    `update station_runs set input = jsonb_build_object(
       'brief', jsonb_build_object('needs', input->'brief'->'needs', 'iteration', input->'brief'->'iteration'),
       'agentSettings', input->'agentSettings', 'resumedFrom', input->'resumedFrom', 'dispatchTags', input->'dispatchTags')
     where station_run_id = $1`,
    [visitId],
  );
}

/** Notifiers on the test database, each its own connection as each replica's would be, all closed together. */
function trackedNotifiers(): { open: () => RunNotifier; closeAll: () => Promise<void> } {
  let opened: RunNotifier[] = [];

  return {
    open: () => {
      const notifier = new PgRunNotifier({ connectionString });

      opened.push(notifier);

      return notifier;
    },
    closeAll: async () => {
      await Promise.all(opened.map((notifier) => notifier.close()));
      opened = [];
    },
  };
}

function createMemoryHarness(): StoreHarness {
  let stores = createMemoryStores({ now: () => FIXED_NOW });

  return {
    name: "memory",
    open: async () => {},
    reset: async () => {
      stores = createMemoryStores({ now: () => FIXED_NOW });
    },
    close: async () => {},
    events: (now) => stores.events(now),
    keepOnlyNeedTexts: async (visitId) => keepOnlyNeedTextsInMemory(stores.state.runs, visitId),
    runs: (now) => stores.runs(now),
    definitions: () => stores.definitions(),
    blobs: () => stores.blobs(),
    records: () => stores.records(),
    briefs: () => stores.briefs(),
    journal: () => stores.journal(),
    journalFeed: () => new MemoryJournalFeed({ journal: stores.state.journal, records: stores.state.records }),
    outside: () => stores.outside(),
    schedules: () => stores.schedules(),
    costs: () => stores.costs(),
    clusters: (now) => stores.clusters(now),
    workerClaims: (now) => stores.workerClaims(now),
    repositorySecrets: (now) => stores.repositorySecrets(now),
    notifier: () => stores.notifier,
  };
}

function keepOnlyNeedTextsInMemory({ visits }: MemoryStores["state"]["runs"], visitId: string): void {
  const visit = visits.find((candidate) => candidate.id === visitId)!;

  visit.brief = { needs: visit.brief.needs, iteration: visit.brief.iteration };
}

export function storeHarnessNamesFor(env: Record<string, string | undefined>): string[] {
  return testsOnPostgres(env) ?["postgres", "memory"] : ["memory"];
}

const harnessFactories: Record<string, () => StoreHarness> = { postgres: createPostgresHarness, memory: createMemoryHarness };

export const storeHarnesses: StoreHarness[] = storeHarnessNamesFor(process.env).map((name) => harnessFactories[name]());

/** Runs `body` once per store implementation that provides every store in `needs` (none: only events), titled "<title> on <harness name>", with that harness opened, reset before each test and closed after. */
export function describeOnEachStore<Needs extends StoreName = never>(
  title: string,
  body: (harness: StoreHarnessWith<Needs>) => void,
  options: { needs: Needs[] } = { needs: [] },
): void {
  const providing = storeHarnesses.filter((harness): harness is StoreHarnessWith<Needs> => options.needs.every((store) => harness[store]));

  describe.each(providing)(`${title} on $name`, (harness) => {
    beforeAll(harness.open);
    beforeEach(harness.reset);
    afterAll(harness.close);
    body(harness);
  });
}

let runIdCounter = 0;

export function fakeRunId(): string {
  runIdCounter += 1;

  return `00000000-0000-4000-8000-${String(runIdCounter).padStart(RUN_ID_SEQUENCE_DIGITS, "0")}`;
}

export async function drainChanged(harness: StoreHarness): Promise<Array<{ tags: string[]; payload: unknown }>> {
  const events = harness.events();
  const claimed = await events.claim({ names: [AGENT_DEFINITION_CHANGED], tags: ["cluster:east", "cluster:west"], limit: 50, claimedBy: "test" });

  await Promise.all(claimed.map((event) => events.ack(event.id)));

  return claimed.map(({ tags, payload }) => ({ tags, payload }));
}
