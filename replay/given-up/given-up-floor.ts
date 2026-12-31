// The floor a replay runs against: the real routes over one store, on a clock of the replay's own.
import type { Server } from "@hapi/hapi";
import { createMemoryStores, openTestPool } from "@floor/store";
import { buildDeps, memoryDeps, type Deps } from "../../apps/api/src/deps.js";
import type { Config } from "../../apps/api/src/config.js";
import { loadGatewayKeys } from "../../apps/api/src/gateway-keys.js";
import { buildServer } from "../../apps/api/src/server.js";
import { testDatabaseUrl, testsOnPostgres } from "../../packages/store/src/test-database.js";

export const SERVICE_TOKEN = "replay-service-token";

/** No git credential provider: that is what withholds the brief of a visit that would write. */
const CONFIG: Config = {
  port: 0,
  databaseUrl: testDatabaseUrl(),
  serviceToken: SERVICE_TOKEN,
  visitTokenSecret: "replay-visit-secret",
  baseUrl: "http://floor.test",
  leaseKey: 0x72706c79n,
  pollMs: 10,
  sweepMs: 0,
  reapMs: 0,
  gatewayKeys: loadGatewayKeys({}),
};

const TRUNCATE_ALL = "truncate definitions, assembly_runs, station_runs, station_run_records, events, blobs, clusters, worker_claims restart identity cascade";

export interface ReplayedFloor {
  deps: Deps;
  server: Server;
}

const stopped = async ({ notifier, databaseProbe }: Deps): Promise<void> => {
  await notifier.close();
  await databaseProbe.close();
};

export interface FloorBackend {
  name: string;
  /** A floor that holds nothing, on the given clock. */
  empty: (now: () => Date) => Promise<ReplayedFloor>;
  close: () => Promise<void>;
}

const serving = async (deps: Deps): Promise<ReplayedFloor> => ({ deps, server: await buildServer(deps, () => true) });

function memoryBackend(): FloorBackend {
  return {
    name: "memory",
    empty: (now) => serving(memoryDeps(createMemoryStores({ now }), CONFIG)),
    close: async () => {},
  };
}

/** One server over one pool, emptied before each replay; the clock it reads is that of the replay in hand. */
function postgresBackend(): FloorBackend {
  let clock: () => Date;

  const open = async () => {
    const pool = await openTestPool();
    const floor = await serving(buildDeps(pool, CONFIG, () => clock()));

    return { pool, floor };
  };

  let opened: ReturnType<typeof open> | undefined;

  return {
    name: "postgres",
    empty: async (now) => {
      clock = now;
      const { pool, floor } = await (opened ??= open());

      await pool.query(TRUNCATE_ALL);

      return floor;
    },
    close: async () => {
      if (!opened) return;
      const { pool, floor } = await opened;

      await stopped(floor.deps);
      await pool.end();
    },
  };
}

export const floorBackends: FloorBackend[] = testsOnPostgres() ? [memoryBackend(), postgresBackend()] : [memoryBackend()];
