import { afterEach, describe, expect, it } from "vitest";
import type { Server } from "@hapi/hapi";
import { createMemoryStores, type MemoryStores, type RunMetrics } from "@floor/store";
import type { Config } from "../config.js";
import { memoryDeps, type Deps } from "../deps.js";
import { loadGatewayKeys } from "../gateway-keys.js";
import { buildServer } from "../server.js";
import { workStarted } from "../test-fixtures.js";

const HTTP_OK = 200;
const HTTP_INTERNAL_ERROR = 500;
const HTTP_UNAVAILABLE = 503;
const LEASE_KEY = 0x74657374n;
const POLL_MS = 10;
const MS_PER_SECOND = 1_000;
const ONE_SECOND = 1;
const TEN_SECONDS = 10;
const FIFTY_ONE_SECONDS = 51;
const EXPECTED_SECOND_READ = 2;
const EXPECTED_THIRD_READ = 3;
const SIXTY_ONE_SECONDS = 61;
const SEVENTY_SECONDS = 70;
const IN_FLIGHT_SETTLE_MS = 20;
const INITIAL_NOW = "2026-12-14T00:00:00Z";
const FINISHED_WORK_METRIC = 'floor_visits_total{line_id="line",node_id="work",outcome="success",kind="service",repo="r"}';

interface MetricsHarness {
  server: Server;
  deps: Deps;
  advanceSeconds: (seconds: number) => void;
  gainLease: () => void;
  readCount: () => number;
  failNextRead: (error: Error) => void;
  holdNextRead: () => () => void;
}

const activeServers: Server[] = [];

describe("GET /metrics pod cache", () => {
  afterEach(async () => {
    await Promise.all(activeServers.splice(0).map((server) => server.stop()));
  });

  it("reads the store once for two scrapes 10 s apart and returns identical text except floor_metrics_age_seconds", async () => {
    const harness = await setupMetricsHarness();

    await workStarted(harness.deps);
    const first = await scrapeMetrics(harness.server);

    harness.advanceSeconds(TEN_SECONDS);
    const second = await scrapeMetrics(harness.server);

    expect({
      statuses: [first.statusCode, second.statusCode],
      reads: harness.readCount(),
      ages: [metricValue(first.payload, "floor_metrics_age_seconds"), metricValue(second.payload, "floor_metrics_age_seconds")],
      sameBody: stripAgeValue(second.payload) === stripAgeValue(first.payload),
    }).toEqual({
      statuses: [HTTP_OK, HTTP_OK],
      reads: 1,
      ages: [0, TEN_SECONDS],
      sameBody: true,
    });
  });

  it("omits a visit finished between scrapes 10 s apart from the second scrape, then reads again 61 s after the first and counts it", async () => {
    const harness = await setupMetricsHarness();
    const { runs } = harness.deps;
    const { visitId } = await workStarted(harness.deps);

    const first = await scrapeMetrics(harness.server);

    await runs.report(visitId, { outcome: "success" });
    harness.advanceSeconds(TEN_SECONDS);
    const second = await scrapeMetrics(harness.server);

    harness.advanceSeconds(FIFTY_ONE_SECONDS);
    const third = await scrapeMetrics(harness.server);

    expect({
      firstOpen: metricValue(first.payload, "floor_visits_open"),
      firstHasFinished: first.payload.includes("floor_visits_total{"),
      secondOpen: metricValue(second.payload, "floor_visits_open"),
      secondHasFinished: second.payload.includes("floor_visits_total{"),
      secondAge: metricValue(second.payload, "floor_metrics_age_seconds"),
      thirdOpen: metricValue(third.payload, "floor_visits_open"),
      thirdFinished: metricValue(third.payload, FINISHED_WORK_METRIC),
      thirdAge: metricValue(third.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      firstOpen: 1,
      firstHasFinished: false,
      secondOpen: 1,
      secondHasFinished: false,
      secondAge: TEN_SECONDS,
      thirdOpen: 0,
      thirdFinished: 1,
      thirdAge: 0,
      reads: EXPECTED_SECOND_READ,
    });
  });

  it("answers the error when the first read fails, 503 without reading on a scrape 1 s later, and reads the store again 61 s after the failure", async () => {
    const harness = await setupMetricsHarness();

    harness.failNextRead(new Error("store read failed"));
    const first = await scrapeMetrics(harness.server);

    harness.advanceSeconds(ONE_SECOND);
    const second = await scrapeMetrics(harness.server);

    harness.advanceSeconds(SIXTY_ONE_SECONDS - ONE_SECOND);
    const third = await scrapeMetrics(harness.server);

    expect({
      statuses: [first.statusCode, second.statusCode, third.statusCode],
      thirdAge: metricValue(third.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      statuses: [HTTP_INTERNAL_ERROR, HTTP_UNAVAILABLE, HTTP_OK],
      thirdAge: 0,
      reads: EXPECTED_SECOND_READ,
    });
  });

  it("answers the error when the read 61 s after a good one fails, the good numbers aged 62 s on a scrape 1 s later without reading, and reads again 61 s after the failure", async () => {
    const harness = await setupMetricsHarness();

    await scrapeMetrics(harness.server);
    harness.advanceSeconds(SIXTY_ONE_SECONDS);
    harness.failNextRead(new Error("store read failed"));
    const failed = await scrapeMetrics(harness.server);

    harness.advanceSeconds(ONE_SECOND);
    const kept = await scrapeMetrics(harness.server);

    harness.advanceSeconds(SIXTY_ONE_SECONDS - ONE_SECOND);
    const fresh = await scrapeMetrics(harness.server);

    expect({
      statuses: [failed.statusCode, kept.statusCode, fresh.statusCode],
      keptAge: metricValue(kept.payload, "floor_metrics_age_seconds"),
      freshAge: metricValue(fresh.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      statuses: [HTTP_INTERNAL_ERROR, HTTP_OK, HTTP_OK],
      keptAge: SIXTY_ONE_SECONDS + ONE_SECOND,
      freshAge: 0,
      reads: EXPECTED_THIRD_READ,
    });
  });

  it("does not read again on a scrape 10 s after a read that took 70 s, and answers its numbers aged 80 s", async () => {
    const harness = await setupMetricsHarness();
    const release = harness.holdNextRead();

    const slow = scrapeMetrics(harness.server);

    await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_SETTLE_MS));
    harness.advanceSeconds(SEVENTY_SECONDS);
    release();
    await slow;

    harness.advanceSeconds(TEN_SECONDS);
    const next = await scrapeMetrics(harness.server);

    expect({
      status: next.statusCode,
      age: metricValue(next.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      status: HTTP_OK,
      age: SEVENTY_SECONDS + TEN_SECONDS,
      reads: 1,
    });
  });

  it("answers the error when the events queue count fails, keeps no partial read, and reads again 61 s later", async () => {
    const harness = await setupMetricsHarness();
    const { events } = harness.deps;
    const originalClaimable = events.claimableCount.bind(events);
    let failClaimable = true;

    events.claimableCount = async () => {
      if (failClaimable) {
        failClaimable = false;
        throw new Error("events count failed");
      }

      return originalClaimable();
    };

    const first = await scrapeMetrics(harness.server);

    harness.advanceSeconds(SIXTY_ONE_SECONDS);
    const second = await scrapeMetrics(harness.server);

    expect({
      statuses: [first.statusCode, second.statusCode],
      secondAge: metricValue(second.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      statuses: [HTTP_INTERNAL_ERROR, HTTP_OK],
      secondAge: 0,
      reads: EXPECTED_SECOND_READ,
    });
  });

  it("reads the store once when two scrapes arrive while the read is still running", async () => {
    const harness = await setupMetricsHarness();
    const release = harness.holdNextRead();

    const first = scrapeMetrics(harness.server);
    const second = scrapeMetrics(harness.server);

    await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_SETTLE_MS));
    const readsWhileRunning = harness.readCount();

    release();
    const [firstResponse, secondResponse] = await Promise.all([first, second]);

    expect({
      readsWhileRunning,
      readsAfter: harness.readCount(),
      statuses: [firstResponse.statusCode, secondResponse.statusCode],
      ages: [metricValue(firstResponse.payload, "floor_metrics_age_seconds"), metricValue(secondResponse.payload, "floor_metrics_age_seconds")],
      samePayload: firstResponse.payload === secondResponse.payload,
    }).toEqual({
      readsWhileRunning: 1,
      readsAfter: 1,
      statuses: [HTTP_OK, HTTP_OK],
      ages: [0, 0],
      samePayload: true,
    });
  });

  it("reports floor_loop_holds_lease 1 on a scrape 10 s later after gaining the lease without re-reading the store", async () => {
    const harness = await setupMetricsHarness();

    const first = await scrapeMetrics(harness.server);

    harness.gainLease();
    harness.advanceSeconds(TEN_SECONDS);
    const second = await scrapeMetrics(harness.server);

    expect({
      firstLease: metricValue(first.payload, "floor_loop_holds_lease"),
      secondLease: metricValue(second.payload, "floor_loop_holds_lease"),
      secondAge: metricValue(second.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      firstLease: 0,
      secondLease: 1,
      secondAge: TEN_SECONDS,
      reads: 1,
    });
  });
});

async function setupMetricsHarness(): Promise<MetricsHarness> {
  let now = new Date(INITIAL_NOW);
  let holdsLease = false;
  let reads = 0;
  let pendingFailure: Error | null = null;
  let pendingGate: Promise<void> | null = null;

  const stores: MemoryStores = createMemoryStores({ now: () => now });
  const deps = memoryDeps(stores, memoryConfig());
  const { runs } = deps;
  const originalMetrics = runs.metrics.bind(runs);

  runs.metrics = async (scrapedAt: Date): Promise<RunMetrics> => {
    reads += 1;

    if (pendingGate) {
      const gate = pendingGate;

      pendingGate = null;
      await gate;
    }

    if (pendingFailure) {
      const failure = pendingFailure;

      pendingFailure = null;
      throw failure;
    }

    return originalMetrics(scrapedAt);
  };

  const server = await buildServer(deps, () => holdsLease);

  activeServers.push(server);

  return {
    server,
    deps,
    advanceSeconds: (seconds: number) => {
      now = new Date(now.getTime() + seconds * MS_PER_SECOND);
    },
    gainLease: () => {
      holdsLease = true;
    },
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

async function scrapeMetrics(server: Server): Promise<{ statusCode: number; payload: string }> {
  const response = await server.inject({ method: "GET", url: "/metrics" });

  return { statusCode: response.statusCode, payload: response.payload };
}

function metricValue(text: string, metric: string): number {
  const line = text.split("\n").find((entry) => entry.startsWith(`${metric} `));

  return line ? Number(line.slice(metric.length + 1)) : Number.NaN;
}

function stripAgeValue(text: string): string {
  return text.replace(/^floor_metrics_age_seconds .*$/m, "floor_metrics_age_seconds <AGE>");
}
