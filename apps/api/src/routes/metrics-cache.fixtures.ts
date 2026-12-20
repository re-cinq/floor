// The /metrics cache tests' harness: a server on the memory stores whose run metrics read can be counted, failed or held, and a clock the test moves.
import type { Server } from "@hapi/hapi";
import { createMemoryStores, type RunMetrics } from "@floor/store";
import type { Config } from "../config.js";
import { memoryDeps, type Deps } from "../deps.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { buildServer } from "../server.js";

export const IN_FLIGHT_SETTLE_MS = 20;
const LEASE_KEY = 0x74657374n;
const POLL_MS = 10;
const MS_PER_SECOND = 1_000;
const INITIAL_NOW = "2026-12-14T00:00:00Z";

export interface MetricsHarness {
  server: Server;
  deps: Deps;
  advanceSeconds: (seconds: number) => void;
  gainLease: () => void;
  readCount: () => number;
  failNextRead: (error: Error) => void;
  holdNextRead: () => () => void;
}

const activeServers: Server[] = [];

export async function stopMetricsServers(): Promise<void> {
  await Promise.all(activeServers.splice(0).map((server) => server.stop()));
}

export async function setupMetricsHarness(): Promise<MetricsHarness> {
  let now = new Date(INITIAL_NOW);
  let holdsLease = false;
  const deps = memoryDeps(createMemoryStores({ now: () => now }), memoryConfig());
  const reads = controlReads(deps.runs);
  const server = await buildServer(deps, () => holdsLease);

  activeServers.push(server);

  return {
    server,
    deps,
    ...reads,
    advanceSeconds: (seconds: number) => {
      now = new Date(now.getTime() + seconds * MS_PER_SECOND);
    },
    gainLease: () => {
      holdsLease = true;
    },
  };
}

type ReadControls = Pick<MetricsHarness, "readCount" | "failNextRead" | "holdNextRead">;

/** Counts the run metrics reads, and makes the next one fail or wait until released. */
function controlReads(runs: Deps["runs"]): ReadControls {
  let reads = 0;
  let pendingFailure: Error | null = null;
  let pendingGate: Promise<void> | null = null;
  const originalMetrics = runs.metrics.bind(runs);

  runs.metrics = async (scrapedAt: Date): Promise<RunMetrics> => {
    reads += 1;
    const [gate, failure] = [pendingGate, pendingFailure];

    [pendingGate, pendingFailure] = [null, null];
    await gate;

    if (failure) {
      throw failure;
    }

    return originalMetrics(scrapedAt);
  };

  return {
    readCount: () => reads,
    failNextRead: (error: Error) => {
      pendingFailure = error;
    },
    holdNextRead: () => {
      let release: () => void = () => undefined;

      pendingGate = new Promise<void>((resolve) => {
        release = resolve;
      });

      return release;
    },
  };
}

function memoryConfig(): Config {
  return {
    port: 0,
    databaseUrl: "memory",
    serviceToken: "test-service-token",
    visitTokenSecret: "test-visit-token-secret",
    baseUrl: "http://localhost:0",
    leaseKey: LEASE_KEY,
    pollMs: POLL_MS,
    sweepMs: 0,
    reapMs: 0,
    gatewayKeys: loadGatewayKeys({}),
  };
}

export async function scrapeMetrics(server: Server): Promise<{ statusCode: number; payload: string }> {
  const response = await server.inject({ method: "GET", url: "/metrics" });

  return { statusCode: response.statusCode, payload: response.payload };
}

export async function scrapeAfter(harness: MetricsHarness, seconds: number): Promise<{ statusCode: number; payload: string }> {
  harness.advanceSeconds(seconds);

  return scrapeMetrics(harness.server);
}

export async function backgroundReadSettled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_SETTLE_MS));
}

export function metricValue(text: string, metric: string): number {
  const line = text.split("\n").find((entry) => entry.startsWith(`${metric} `));

  return line ? Number(line.slice(metric.length + 1)) : Number.NaN;
}

export function stripAgeValue(text: string): string {
  return text.replace(/^floor_metrics_age_seconds .*$/m, "floor_metrics_age_seconds <AGE>");
}
