import { describe, expect, it } from "vitest";
import type { Server } from "@hapi/hapi";
import { createMemoryStores, openTestPool, testDatabaseUrl, type LineBody, type PgPool, type StationBody } from "@floor/store";
import { loadConfig, type Config } from "../config.js";
import { buildDeps, memoryDeps, type Deps } from "../deps.js";
import { buildServer } from "../server.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET } from "../test-server.js";

const HTTP_OK = 200;
const AGENT_TIMEOUT_MINUTES = 20;
const INITIAL_TIME_ISO = "2026-01-01T09:59:00Z";
const TRUNCATE_ALL = "truncate definitions, assembly_runs, station_runs, station_run_records, events, blobs, clusters, worker_claims restart identity cascade";

const WORKER_STATION: StationBody = {
  kind: "agent",
  agentDefinition: "worker-agent",
  outcomes: ["success"],
  needs: [],
  produces: [],
};

const HUMAN_APPROVER: StationBody = {
  kind: "human",
  outcomes: ["approved", "rejected"],
  needs: [],
  produces: [],
};

const REVIEW_LOOP: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [
    { id: "work", station: "worker" },
    { id: "approve", station: "approver" },
    { id: "done" },
  ],
  edges: [
    { from: "work", to: "approve", on: "success" },
    { from: "approve", to: "done", on: "approved" },
    { from: "approve", to: "work", on: "rejected", iterationMax: 1 },
  ],
};

interface TestFloor {
  deps: Deps;
  server: Server;
  setNow: (isoTime: string) => void;
  close: () => Promise<void>;
}

async function openFloor(store: "memory" | "postgres"): Promise<TestFloor> {
  let current = new Date(INITIAL_TIME_ISO);
  const now = () => current;

  const setNow = (isoTime: string) => {
    current = new Date(isoTime);
  };

  if (store === "memory") {
    const stores = createMemoryStores({ now });
    const deps = memoryDeps(stores, buildConfig("memory"));
    const server = await buildServer(deps, () => false);

    return {
      deps,
      server,
      setNow,
      close: () => server.stop(),
    };
  }

  const pool: PgPool = await openTestPool();

  await pool.query(TRUNCATE_ALL);
  const deps = buildDeps(pool, buildConfig(testDatabaseUrl()), now);
  const server = await buildServer(deps, () => false);

  return {
    deps,
    server,
    setNow,
    close: async () => {
      await server.stop();
      await deps.notifier.close();
      await deps.databaseProbe.close();
      await pool.end();
    },
  };
}

async function seedHumanWaitScenario({ deps, setNow }: TestFloor): Promise<void> {
  await deps.definitions.put("agent_definition", "worker-agent", {
    settings: { model: "claude-x", prompt: "Work.", image: "img:1", timeoutMinutes: AGENT_TIMEOUT_MINUTES },
  });
  await deps.definitions.put("station", "worker", WORKER_STATION);
  await deps.definitions.put("station", "approver", HUMAN_APPROVER);
  await deps.definitions.put("station", "approver-twin", HUMAN_APPROVER);
  await deps.definitions.put("line", "review-loop", REVIEW_LOOP);

  setNow("2026-01-01T09:59:00Z");
  const fastRun = (await deps.runs.start({ lineId: "review-loop", repo: null, startItems: {} })).run.id;
  const workVisit = (await deps.runs.openVisit(fastRun, "work", 1)).visit.id;

  setNow("2026-01-01T10:00:00Z");
  await deps.runs.report(workVisit, { outcome: "success" });
  const fastApprove = (await deps.runs.openVisit(fastRun, "approve", 1)).visit.id;

  setNow("2026-01-01T10:20:00Z");
  await deps.runs.report(fastApprove, { outcome: "approved" });

  setNow("2026-01-01T10:00:00Z");
  const slowRun = (await deps.runs.start({ lineId: "review-loop", repo: null, startItems: {} })).run.id;
  const slowApprove = (await deps.runs.openVisit(slowRun, "approve", 1)).visit.id;

  setNow("2026-01-02T11:00:00Z");
  await deps.runs.report(slowApprove, { outcome: "approved" });

  setNow("2026-01-02T10:00:00Z");
  const cancelledRun = (await deps.runs.start({ lineId: "review-loop", repo: null, startItems: {} })).run.id;

  await deps.runs.openVisit(cancelledRun, "approve", 1);
  setNow("2026-01-02T10:05:00Z");
  await deps.runs.cancel(cancelledRun, "stopped");
  await deps.runs.openVisitByHand(cancelledRun, "done", "ana");

  setNow("2026-01-02T12:00:00Z");
  const openRun = (await deps.runs.start({ lineId: "review-loop", repo: null, startItems: {} })).run.id;

  await deps.runs.openVisit(openRun, "approve", 1);
  setNow("2026-01-02T12:30:00Z");
}

function humanWaitHistogramBlock(payload: string): { typeLine: string | undefined; sampleLines: string[] } {
  const lines = payload.split("\n");
  const helpIndex = lines.findIndex((line) => line.startsWith("# HELP floor_human_wait_seconds "));

  if (helpIndex === -1) return { typeLine: undefined, sampleLines: [] };

  const rest = lines.slice(helpIndex + 2);
  const nextHelpIndex = rest.findIndex((line) => line.startsWith("# HELP "));
  const section = nextHelpIndex === -1 ? rest : rest.slice(0, nextHelpIndex);

  return {
    typeLine: lines[helpIndex + 1],
    sampleLines: section.filter((line) => line.startsWith("floor_human_wait_seconds")),
  };
}

describe("GET /metrics floor_human_wait_seconds", () => {
  it.each(["memory", "postgres"] as const)(
    "serves floor_human_wait_seconds histogram over finished non-cancelled human visits on %s",
    async (store) => {
      const floor = await openFloor(store);

      try {
        await seedHumanWaitScenario(floor);
        const response = await floor.server.inject({ method: "GET", url: "/metrics" });

        expect({
          statusCode: response.statusCode,
          histogram: humanWaitHistogramBlock(response.payload),
        }).toEqual({
          statusCode: HTTP_OK,
          histogram: {
            typeLine: "# TYPE floor_human_wait_seconds histogram",
            sampleLines: [
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="60"} 0',
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="600"} 0',
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="3600"} 1',
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="28800"} 1',
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="86400"} 1',
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="259200"} 2',
              'floor_human_wait_seconds_bucket{line_id="review-loop",node_id="approve",le="+Inf"} 2',
              'floor_human_wait_seconds_sum{line_id="review-loop",node_id="approve"} 91200',
              'floor_human_wait_seconds_count{line_id="review-loop",node_id="approve"} 2',
            ],
          },
        });
      } finally {
        await floor.close();
      }
    },
  );
});

function buildConfig(databaseUrl: string): Config {
  return {
    ...loadConfig({
      FLOOR_DATABASE_URL: databaseUrl,
      FLOOR_SERVICE_TOKEN: SERVICE_TOKEN,
      FLOOR_VISIT_TOKEN_SECRET: VISIT_TOKEN_SECRET,
      FLOOR_BASE_URL: "http://localhost:0",
    }),
    port: 0,
  };
}
