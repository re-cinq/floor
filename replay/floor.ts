// The floor a replay calls over HTTP: the real server and the real loop, on either store, on a clock of the replay's own.
import type { Server, ServerInjectOptions } from "@hapi/hapi";
import { createMemoryStores, openTestPool, type PgPool } from "@floor/store";
import { buildDeps, memoryDeps, type Deps } from "../apps/api/src/deps.js";
import { memoryConfig } from "../apps/api/src/embed.js";
import { buildLoop, type FloorLoop } from "../apps/api/src/engine/loop.js";
import { loadGatewayKeys } from "../apps/api/src/gateway-keys.js";
import { ed25519TestKey } from "../apps/api/src/gateway-test-keys.js";
import { buildServer } from "../apps/api/src/server.js";
import { testDatabaseUrl, testsOnPostgres } from "../packages/store/src/test-database.js";

export const SERVICE_TOKEN = "replay-service-token";

const TABLES = "definitions, assembly_runs, station_runs, station_run_records, events, blobs, clusters, worker_claims, cluster_secret_reports, cluster_repository_secrets, repository_secret_changes";

const CONFIG = {
  ...memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: "replay-visit-token-secret", holder: "replay" }),
  gatewayKeys: loadGatewayKeys({ FLOOR_GATEWAY_SIGNING_KEY: ed25519TestKey().pem }),
};

/** The floor's stores and clock, with the server and the loop over them. */
export interface ReplayedFloor extends Deps {
  server: Server;
  loop: FloorLoop;
}

export interface FloorBackend {
  name: string;
  /** An empty floor on the given clock; the one opened before it is stopped. */
  empty: (now: () => Date) => Promise<ReplayedFloor>;
  close: () => Promise<void>;
}

export async function call(floor: ReplayedFloor, options: ServerInjectOptions, token = SERVICE_TOKEN) {
  const { server } = floor;
  const response = await server.inject({ ...options, headers: { authorization: `Bearer ${token}` } });

  return { statusCode: response.statusCode, result: response.result as unknown };
}

export const floorBackends: FloorBackend[] = testsOnPostgres() ? [memoryBackend(), postgresBackend()] : [memoryBackend()];

function memoryBackend(): FloorBackend {
  return floorBackend("memory", async (now) => memoryDeps(createMemoryStores({ now }), CONFIG), async () => {});
}

function postgresBackend(): FloorBackend {
  let pool: PgPool | undefined;

  const depsFor = async (now: () => Date) => {
    pool ??= await openTestPool();
    await pool.query(`truncate ${TABLES} restart identity cascade`);

    return buildDeps(pool, { ...CONFIG, databaseUrl: testDatabaseUrl() }, now);
  };

  return floorBackend("postgres", depsFor, async () => pool?.end());
}

function floorBackend(name: string, depsFor: (now: () => Date) => Promise<Deps>, release: () => Promise<void>): FloorBackend {
  let opened: ReplayedFloor | undefined;

  const stopOpened = async () => {
    if (opened) await stop(opened);
  };

  return {
    name,
    empty: async (now) => {
      await stopOpened();
      const deps = await depsFor(now);
      const loop = buildLoop(deps, "replay");

      opened = { ...deps, loop, server: await buildServer(deps, () => loop.holdsLease()) };

      return opened;
    },
    close: async () => {
      await stopOpened();
      await release();
    },
  };
}

async function stop({ loop, server, notifier, databaseProbe }: ReplayedFloor): Promise<void> {
  await loop.stop();
  await server.stop();
  await notifier.close();
  await databaseProbe.close();
}
