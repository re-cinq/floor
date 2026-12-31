// The stores the dispatcher runs on, in memory or on Postgres, empty and on a clock of the replay's own.
import { AssemblyRunStore, ClusterStore, DefinitionsStore, EventStore, OutsideEvents, SchedulesStore, createMemoryStores, openTestPool, type PgPool } from "@floor/store";
import { testsOnPostgres } from "../../packages/store/src/test-database.js";
import type { DispatcherDeps } from "../../apps/api/src/engine/dispatcher.js";
import type { DefinitionCatalog } from "@floor/store";

export type ReplayedStores = Omit<DispatcherDeps, "claimedBy"> & { definitions: DefinitionCatalog };

export interface StoreBackend {
  name: string;
  empty: (now: () => Date) => Promise<ReplayedStores>;
  close: () => Promise<void>;
}

// Deletes, not a truncate: the tables hold a handful of rows and every step of the model starts again.
const EMPTY_TABLES = ["station_run_records", "station_runs", "assembly_runs", "events", "definitions"].map((table) => `delete from ${table}`).join("; ");

function memoryBackend(): StoreBackend {
  return {
    name: "memory",
    empty: async (now) => {
      const stores = createMemoryStores({ now });

      return { runs: stores.runs(), events: stores.events(), definitions: stores.definitions(), outside: stores.outside(), schedules: stores.schedules(), clusters: stores.clusters() };
    },
    close: async () => {},
  };
}

function postgresBackend(): StoreBackend {
  let opened: Promise<PgPool> | undefined;

  return {
    name: "postgres",
    empty: async (now) => {
      const pool = await (opened ??= openTestPool());

      await pool.query(EMPTY_TABLES);

      return postgresStores(pool, now);
    },
    close: async () => {
      await (await opened)?.end();
    },
  };
}

function postgresStores(pool: PgPool, now: () => Date): ReplayedStores {
  const runs = new AssemblyRunStore({ pool, now });
  const events = new EventStore({ connection: pool, now });
  const definitions = new DefinitionsStore({ connection: pool });

  return {
    runs,
    events,
    definitions,
    outside: new OutsideEvents({ runs, definitions, events }),
    schedules: new SchedulesStore({ definitions, events, now }),
    clusters: new ClusterStore({ pool, now }),
  };
}

export const storeBackends: StoreBackend[] = testsOnPostgres() ? [memoryBackend(), postgresBackend()] : [memoryBackend()];
