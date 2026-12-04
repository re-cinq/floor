// The store implementations a shared suite runs over. A shared suite seeds and checks only through store methods; what differs per backend (open, reset, close) lives here.
import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import { AssemblyRunStore, type RunStore } from "./assembly-run-store.js";
import { BlobsStore, type BlobStorage } from "./blobs.js";
import { DefinitionsStore, type DefinitionCatalog } from "./definitions.js";
import { DispatchBriefs, type BriefSource } from "./dispatch-brief.js";
import { EventStore, type EventQueue } from "./events.js";
import { MemoryBlobStorage, createMemoryBlobState } from "./memory-blobs.js";
import { MemoryDefinitionCatalog, createMemoryDefinitionState } from "./memory-definitions.js";
import { MemoryEventStore, createMemoryEventState } from "./memory-events.js";
import { MemoryRecordTrail, createMemoryRecordState } from "./memory-records.js";
import type { PgPool } from "./pg.js";
import { RecordsStore, type RecordTrail } from "./records.js";
import { openTestPool } from "./test-database.js";

export const FIXED_NOW = new Date("2026-01-01T00:00:00Z");

const RUN_ID_SEQUENCE_DIGITS = 12;

/** The stores beyond the event queue, which every implementation offers; one that does not yet offer a store leaves it out. */
interface OptionalStores {
  runs: (now?: () => Date) => RunStore;
  definitions: () => DefinitionCatalog;
  blobs: () => BlobStorage;
  records: () => RecordTrail;
  briefs: () => BriefSource;
}

export type StoreName = keyof OptionalStores;

export interface StoreHarness extends Partial<OptionalStores> {
  name: string;
  open: () => Promise<void>;
  reset: () => Promise<void>;
  close: () => Promise<void>;
  events: (now?: () => Date) => EventQueue;
}

export type StoreHarnessWith<Needs extends StoreName> = StoreHarness & Required<Pick<OptionalStores, Needs>>;

function createPostgresHarness(): StoreHarness {
  let pool: PgPool;
  const runs = (now: () => Date = () => FIXED_NOW) => new AssemblyRunStore({ pool, now });
  const definitions = () => new DefinitionsStore({ connection: pool });

  return {
    name: "postgres",
    open: async () => {
      pool = await openTestPool();
    },
    reset: async () => {
      await pool.query("truncate events, assembly_runs, definitions, blobs, station_run_records restart identity cascade");
    },
    close: () => pool.end(),
    events: (now = () => FIXED_NOW) => new EventStore({ connection: pool, now }),
    runs,
    definitions,
    blobs: () => new BlobsStore({ connection: pool }),
    records: () => new RecordsStore({ pool }),
    briefs: () => new DispatchBriefs({ pool, runs: runs(), definitions: definitions() }),
  };
}

function createMemoryHarness(): StoreHarness {
  let state = createMemoryEventState();
  let blobState = createMemoryBlobState();
  let recordState = createMemoryRecordState();
  let definitionState = createMemoryDefinitionState();

  return {
    name: "memory",
    open: () => Promise.resolve(),
    reset: () => {
      state = createMemoryEventState();
      blobState = createMemoryBlobState();
      recordState = createMemoryRecordState();
      definitionState = createMemoryDefinitionState();

      return Promise.resolve();
    },
    close: () => Promise.resolve(),
    events: (now = () => FIXED_NOW) => new MemoryEventStore({ state, now }),
    definitions: () => new MemoryDefinitionCatalog({ state: definitionState, now: () => FIXED_NOW }),
    blobs: () => new MemoryBlobStorage({ state: blobState, now: () => FIXED_NOW }),
    records: () => new MemoryRecordTrail({ state: recordState }),
    // No runs or briefs yet: run-store suites run on Postgres only until the in-memory run store lands.
  };
}

export const storeHarnesses: StoreHarness[] = [createPostgresHarness(), createMemoryHarness()];

/** Runs `body` once per store implementation that provides every store in `needs` (none: only events), titled "<title> on <harness name>", with that harness opened, reset before each test and closed after. */
export function describeOnEachStore<Needs extends StoreName = never>(
  title: string,
  body: (harness: StoreHarnessWith<Needs>) => void,
  options: { needs: Needs[] } = { needs: [] },
): void {
  const providing = storeHarnesses.filter((harness): harness is StoreHarnessWith<Needs> =>
    options.needs.every((store) => harness[store]),
  );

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
