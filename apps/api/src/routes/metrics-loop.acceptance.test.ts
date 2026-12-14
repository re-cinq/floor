import { describe, expect, it } from "vitest";
import type { Server } from "@hapi/hapi";
import { createMemoryStores, openTestPool, testDatabaseUrl, type LineBody, type PgPool, type StationBody } from "@floor/store";
import { DEFAULT_POLL_MS, DEFAULT_REAP_MS, DEFAULT_SWEEP_MS, FLOOR_LEASE_KEY, type Config } from "../config.js";
import { buildDeps, memoryDeps, type Deps } from "../deps.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { buildServer } from "../server.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET } from "../test-server.js";

const STEP_MS = 1000;
const BASE_TIME_MS = Date.parse("2026-01-01T00:00:00Z");
const SELF_LOOP_BUDGET = 2;
const FINAL_FIX_ITERATION = 3;
const HTTP_OK = 200;

const TRUNCATE_TABLES = "truncate definitions, assembly_runs, station_runs, station_run_records, events, blobs, clusters, worker_claims restart identity cascade";

const SERVICE: StationBody = {
  kind: "service",
  outcomes: ["success", "failed"],
  needs: [],
  produces: [],
};

const BUILD: LineBody = {
  entry: "implement",
  exit: "done",
  args: {},
  nodes: [
    { id: "implement", station: "worker" },
    { id: "validate", station: "worker" },
    { id: "done" },
  ],
  edges: [
    { from: "implement", to: "validate", on: "success" },
    { from: "validate", to: "implement", on: "failed", iterationMax: 1 },
    { from: "validate", to: "done", on: "success" },
  ],
};

const REPAIR: LineBody = {
  entry: "fix",
  exit: "done",
  args: {},
  nodes: [{ id: "fix", station: "worker" }, { id: "done" }],
  edges: [
    { from: "fix", to: "fix", on: "failed", iterationMax: SELF_LOOP_BUDGET },
    { from: "fix", to: "done", on: "success" },
  ],
};

interface FloorHarness {
  deps: Deps;
  server: Server;
  advance: () => void;
  close: () => Promise<void>;
}

async function openMemoryFloor(): Promise<FloorHarness> {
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

async function openPostgresFloor(): Promise<FloorHarness> {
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

async function seedLoopScenario({ deps, advance }: FloorHarness): Promise<void> {
  await deps.definitions.put("station", "worker", SERVICE);
  await deps.definitions.put("line", "build", BUILD);
  await deps.definitions.put("line", "repair", REPAIR);

  async function step(runId: string, nodeId: string, iteration: number, outcome: string): Promise<void> {
    advance();
    const { visit } = await deps.runs.openVisit(runId, nodeId, iteration);

    advance();
    await deps.runs.report(visit.id, { outcome });
  }

  const buildRun = (await deps.runs.start({ lineId: "build", repo: null, startItems: {} })).run.id;
  await step(buildRun, "implement", 1, "success");
  await step(buildRun, "validate", 1, "failed");
  await step(buildRun, "implement", 2, "success");
  await step(buildRun, "validate", 2, "failed");

  const repairRun = (await deps.runs.start({ lineId: "repair", repo: null, startItems: {} })).run.id;
  await step(repairRun, "fix", 1, "failed");
  await step(repairRun, "fix", 2, "failed");
  await step(repairRun, "fix", FINAL_FIX_ITERATION, "success");

  const cancelledRun = (await deps.runs.start({ lineId: "build", repo: null, startItems: {} })).run.id;
  await step(cancelledRun, "implement", 1, "success");
  await step(cancelledRun, "validate", 1, "failed");
  advance();
  await deps.runs.openVisit(cancelledRun, "implement", 2);
  advance();
  await deps.runs.cancel(cancelledRun, "cancelled by caller");
  advance();
  await deps.runs.openVisitByHand(cancelledRun, "done", "ana");
}

function seriesBlock(text: string, metricName: string): { typeLine: string | undefined; sampleLines: string[] } {
  const lines = text.split("\n");
  const helpIndex = lines.findIndex((line) => line.startsWith(`# HELP ${metricName} `));

  if (helpIndex === -1) return { typeLine: undefined, sampleLines: [] };

  const typeLine = lines[helpIndex + 1];
  const sampleLines = lines.slice(helpIndex + 2).filter((line) => line.startsWith(`${metricName}{`));

  return { typeLine, sampleLines };
}

describe("GET /metrics loop metrics", () => {
  it.each([
    { store: "memory", open: openMemoryFloor },
    { store: "postgres", open: openPostgresFloor },
  ])("exposes floor_loop_backs_total and floor_loop_limit_hits_total as gauges in Prometheus text on $store", async ({ open }) => {
    const harness = await open();

    try {
      await seedLoopScenario(harness);
      const response = await harness.server.inject({ method: "GET", url: "/metrics" });

      expect({
        statusCode: response.statusCode,
        loopBacks: seriesBlock(response.payload, "floor_loop_backs_total"),
        loopLimitHits: seriesBlock(response.payload, "floor_loop_limit_hits_total"),
      }).toEqual({
        statusCode: HTTP_OK,
        loopBacks: {
          typeLine: "# TYPE floor_loop_backs_total gauge",
          sampleLines: [
            'floor_loop_backs_total{line_id="build",from_node_id="implement",to_node_id="validate"} 1',
            'floor_loop_backs_total{line_id="build",from_node_id="validate",to_node_id="implement"} 1',
            'floor_loop_backs_total{line_id="repair",from_node_id="fix",to_node_id="fix"} 2',
          ],
        },
        loopLimitHits: {
          typeLine: "# TYPE floor_loop_limit_hits_total gauge",
          sampleLines: ['floor_loop_limit_hits_total{line_id="build",node_id="validate"} 1'],
        },
      });
    } finally {
      await harness.close();
    }
  });
});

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
