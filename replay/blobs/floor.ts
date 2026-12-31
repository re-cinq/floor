// The floor a replay calls: the real routes and loop over memory stores, or over Postgres with FLOOR_TEST_PG=1, on a clock of the replay's own.
import type { Server } from "@hapi/hapi";
import { createMemoryStores, openTestPool, testDatabaseUrl, type PgPool } from "@floor/store";
import type { Config } from "../../apps/api/src/config.js";
import { buildDeps, memoryDeps, type Deps } from "../../apps/api/src/deps.js";
import { loadGatewayKeys } from "../../apps/api/src/gateway-keys.js";
import { buildServer } from "../../apps/api/src/server.js";
import { mintVisitToken } from "../../apps/api/src/visit-token.js";
import { testsOnPostgres } from "../../packages/store/src/test-database.js";

export interface ReplayedFloor {
  deps: Deps;
  server: Server;
  /** Takes a blob out of the store, leaving no trace of it. */
  forget: (hash: string) => Promise<void>;
  /** Says when the store first held the bytes of a blob: Postgres dates them by its own clock. */
  date: (hash: string, storedAt: Date) => Promise<void>;
}

export interface FloorBackend {
  name: string;
  empty: (now: () => Date, everyMs: number) => Promise<ReplayedFloor>;
  close: () => Promise<void>;
}

const SERVICE_TOKEN = "replay-service-token";
const VISIT_TOKEN_SECRET = "replay-visit-secret";
const FAR_DEADLINE = new Date("2027-01-01T00:00:00Z");
// Deletes, in the order the references allow: a truncate syncs files to disk, which every one of the replays would wait for.
const EMPTIED = ["visit_uploads", "station_run_records", "station_runs", "run_feed", "assembly_runs", "events", "blobs", "definitions"].map((table) => `delete from ${table}`).join("; ");

export const serviceHeaders = (): Record<string, string> => ({ authorization: `Bearer ${SERVICE_TOKEN}` });

export const visitHeaders = (visitId: string): Record<string, string> => ({ authorization: `Bearer ${mintVisitToken(visitId, FAR_DEADLINE, VISIT_TOKEN_SECRET)}` });

function memoryBackend(): FloorBackend {
  return {
    name: "memory",
    empty: async (now, everyMs) => {
      const stores = createMemoryStores({ now });
      const deps = memoryDeps(stores, configOf(everyMs));
      const { blobs } = stores.state.blobs;

      return {
        deps,
        server: await buildServer(deps, () => true),
        forget: async (hash) => void blobs.delete(hash),
        date: async (hash, storedAt) => void (blobs.get(hash)!.createdAt = storedAt),
      };
    },
    close: async () => {},
  };
}

function postgresBackend(): FloorBackend {
  let pool: PgPool | undefined;
  let deps: Deps | undefined;

  return {
    name: "postgres",
    empty: async (now, everyMs) => {
      const opened = (pool ??= await openTestPool());

      await deps?.notifier.close();
      await deps?.databaseProbe.close();
      await opened.query(EMPTIED);
      deps = buildDeps(opened, configOf(everyMs), now);

      return {
        deps,
        server: await buildServer(deps, () => true),
        forget: async (hash) => void (await opened.query("delete from blobs where hash = $1", [hash])),
        date: async (hash, storedAt) => void (await opened.query("update blobs set created_at = $2 where hash = $1", [hash, storedAt])),
      };
    },
    close: async () => {
      await deps?.notifier.close();
      await deps?.databaseProbe.close();
      await pool?.end();
    },
  };
}

function configOf(everyMs: number): Config {
  return {
    port: 0,
    databaseUrl: testDatabaseUrl(),
    serviceToken: SERVICE_TOKEN,
    visitTokenSecret: VISIT_TOKEN_SECRET,
    baseUrl: "http://localhost:0",
    leaseKey: 0x7265706cn,
    pollMs: 10,
    sweepMs: everyMs,
    reapMs: everyMs,
    gatewayKeys: loadGatewayKeys({}),
  };
}

export const floorBackends: FloorBackend[] = testsOnPostgres() ? [memoryBackend(), postgresBackend()] : [memoryBackend()];
