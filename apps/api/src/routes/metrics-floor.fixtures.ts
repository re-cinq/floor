import type { Server } from "@hapi/hapi";
import { createMemoryStores, openTestPool, testDatabaseUrl, type PgPool } from "@floor/store";
import { DEFAULT_POLL_MS, DEFAULT_REAP_MS, DEFAULT_SWEEP_MS, FLOOR_LEASE_KEY, type Config } from "../config.js";
import { buildDeps, memoryDeps, type Deps } from "../deps.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { buildServer } from "../server.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET } from "../test-server.js";

const STEP_MS = 1000;
export const BASE_TIME_MS = Date.parse("2026-01-01T00:00:00Z");
export const HTTP_OK = 200;

const TRUNCATE_TABLES = "truncate definitions, assembly_runs, station_runs, station_run_records, events, blobs, clusters, worker_claims restart identity cascade";

export interface FloorHarness {
  deps: Deps;
  server: Server;
  advance: () => void;
  close: () => Promise<void>;
}

export async function openMemoryFloor(): Promise<FloorHarness> {
  let timeMs = BASE_TIME_MS;
  const stores = createMemoryStores({ now: () => new Date(timeMs) });
  const deps = memoryDeps(stores, testConfig("memory"));
  const server = await buildServer(deps, () => false);

  return {
    deps,
    server,
    advance: () => {
      timeMs += STEP_MS;
    },
    close: async () => {
      await server.stop();
    },
  };
}

export async function openPostgresFloor(): Promise<FloorHarness> {
  let timeMs = BASE_TIME_MS;
  const pool: PgPool = await openTestPool();

  await pool.query(TRUNCATE_TABLES);
  const deps = buildDeps(pool, testConfig(testDatabaseUrl()), () => new Date(timeMs));
  const server = await buildServer(deps, () => false);

  return {
    deps,
    server,
    advance: () => {
      timeMs += STEP_MS;
    },
    close: async () => {
      await server.stop();
      await deps.notifier.close();
      await deps.databaseProbe.close();
      await pool.end();
    },
  };
}

export function seriesBlock(text: string, metricName: string): { typeLine: string | undefined; sampleLines: string[] } {
  const lines = text.split("\n");
  const helpIndex = lines.findIndex((line) => line.startsWith(`# HELP ${metricName} `));

  if (helpIndex === -1) return { typeLine: undefined, sampleLines: [] };

  const typeLine = lines[helpIndex + 1];
  const sampleLines = lines.slice(helpIndex + 2).filter((line) => line.startsWith(`${metricName}{`));

  return { typeLine, sampleLines };
}

function testConfig(databaseUrl: string): Config {
  return {
    port: 0,
    databaseUrl,
    serviceToken: SERVICE_TOKEN,
    visitTokenSecret: VISIT_TOKEN_SECRET,
    baseUrl: "http://localhost:0",
    leaseKey: FLOOR_LEASE_KEY,
    pollMs: DEFAULT_POLL_MS,
    sweepMs: DEFAULT_SWEEP_MS,
    reapMs: DEFAULT_REAP_MS,
    gatewayKeys: loadGatewayKeys({}),
  };
}
