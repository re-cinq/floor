import { afterEach, describe, expect, it } from "vitest";
import { workStarted } from "../test-fixtures.js";
import { IN_FLIGHT_SETTLE_MS, backgroundReadSettled, metricValue, scrapeAfter, scrapeMetrics, setupMetricsHarness, stopMetricsServers, stripAgeValue } from "./metrics-cache.fixtures.js";

const HTTP_OK = 200;
const HTTP_INTERNAL_ERROR = 500;
const HTTP_UNAVAILABLE = 503;
const ONE_SECOND = 1;
const TEN_SECONDS = 10;
const FIFTY_ONE_SECONDS = 51;
const EXPECTED_SECOND_READ = 2;
const EXPECTED_THIRD_READ = 3;
const SIXTY_ONE_SECONDS = 61;
const SEVENTY_SECONDS = 70;
const FINISHED_WORK_METRIC = 'floor_visits_total{line_id="line",node_id="work",outcome="success",kind="service",repo="r"}';


describe("GET /metrics pod cache", () => {
  afterEach(async () => {
    await stopMetricsServers();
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

  it("omits a visit finished between scrapes 10 s apart from the second scrape, answers the first numbers aged 61 s on a scrape 61 s after the first while reading again, and counts it on a scrape 1 s later", async () => {
    const harness = await setupMetricsHarness();
    const { runs } = harness.deps;
    const { visitId } = await workStarted(harness.deps);

    const first = await scrapeMetrics(harness.server);

    await runs.report(visitId, { outcome: "success" });
    const second = await scrapeAfter(harness, TEN_SECONDS);

    const third = await scrapeAfter(harness, FIFTY_ONE_SECONDS);

    await backgroundReadSettled();
    const fourth = await scrapeAfter(harness, ONE_SECOND);

    expect({
      firstOpen: metricValue(first.payload, "floor_visits_open"),
      firstHasFinished: first.payload.includes("floor_visits_total{"),
      secondOpen: metricValue(second.payload, "floor_visits_open"),
      secondHasFinished: second.payload.includes("floor_visits_total{"),
      secondAge: metricValue(second.payload, "floor_metrics_age_seconds"),
      thirdOpen: metricValue(third.payload, "floor_visits_open"),
      thirdAge: metricValue(third.payload, "floor_metrics_age_seconds"),
      fourthOpen: metricValue(fourth.payload, "floor_visits_open"),
      fourthFinished: metricValue(fourth.payload, FINISHED_WORK_METRIC),
      fourthAge: metricValue(fourth.payload, "floor_metrics_age_seconds"),
      reads: harness.readCount(),
    }).toEqual({
      firstOpen: 1,
      firstHasFinished: false,
      secondOpen: 1,
      secondHasFinished: false,
      secondAge: TEN_SECONDS,
      thirdOpen: 1,
      thirdAge: SIXTY_ONE_SECONDS,
      fourthOpen: 0,
      fourthFinished: 1,
      fourthAge: ONE_SECOND,
      reads: EXPECTED_SECOND_READ,
    });
  });

  it("answers a scrape 61 s after a read at once with its numbers aged 61 s while the next read is still running", async () => {
    const harness = await setupMetricsHarness();

    await scrapeMetrics(harness.server);
    harness.advanceSeconds(SIXTY_ONE_SECONDS);
    const release = harness.holdNextRead();

    const answer = await Promise.race([
      scrapeMetrics(harness.server),
      new Promise<"waited for the read">((resolve) => setTimeout(() => resolve("waited for the read"), IN_FLIGHT_SETTLE_MS)),
    ]);
    const readsWhileRunning = harness.readCount();

    release();
    await backgroundReadSettled();

    expect({
      status: typeof answer === "string" ? answer : answer.statusCode,
      age: typeof answer === "string" ? answer : metricValue(answer.payload, "floor_metrics_age_seconds"),
      readsWhileRunning,
    }).toEqual({
      status: HTTP_OK,
      age: SIXTY_ONE_SECONDS,
      readsWhileRunning: EXPECTED_SECOND_READ,
    });
  });

  it("reads the store once more for two scrapes 61 s and 62 s after a read while that read is still running, and answers both with its numbers aged 61 s and 62 s", async () => {
    const harness = await setupMetricsHarness();

    await scrapeMetrics(harness.server);
    harness.advanceSeconds(SIXTY_ONE_SECONDS);
    const release = harness.holdNextRead();
    const first = await scrapeMetrics(harness.server);
    const second = await scrapeAfter(harness, ONE_SECOND);
    const readsWhileRunning = harness.readCount();

    release();
    await backgroundReadSettled();

    expect({
      statuses: [first.statusCode, second.statusCode],
      ages: [metricValue(first.payload, "floor_metrics_age_seconds"), metricValue(second.payload, "floor_metrics_age_seconds")],
      readsWhileRunning,
      readsAfter: harness.readCount(),
    }).toEqual({
      statuses: [HTTP_OK, HTTP_OK],
      ages: [SIXTY_ONE_SECONDS, SIXTY_ONE_SECONDS + ONE_SECOND],
      readsWhileRunning: EXPECTED_SECOND_READ,
      readsAfter: EXPECTED_SECOND_READ,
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

  it("answers the good numbers aged 61 s while the read started 61 s after them fails, the same numbers aged 62 s 1 s later without reading, and reads again 61 s after the failure", async () => {
    const harness = await setupMetricsHarness();

    await scrapeMetrics(harness.server);
    harness.advanceSeconds(SIXTY_ONE_SECONDS);
    harness.failNextRead(new Error("store read failed"));
    const failing = await scrapeMetrics(harness.server);

    await backgroundReadSettled();
    const kept = await scrapeAfter(harness, ONE_SECOND);

    await scrapeAfter(harness, SIXTY_ONE_SECONDS - ONE_SECOND);
    await backgroundReadSettled();
    const fresh = await scrapeAfter(harness, ONE_SECOND);

    expect({
      statuses: [failing.statusCode, kept.statusCode, fresh.statusCode],
      ages: [metricValue(failing.payload, "floor_metrics_age_seconds"), metricValue(kept.payload, "floor_metrics_age_seconds"), metricValue(fresh.payload, "floor_metrics_age_seconds")],
      reads: harness.readCount(),
    }).toEqual({
      statuses: [HTTP_OK, HTTP_OK, HTTP_OK],
      ages: [SIXTY_ONE_SECONDS, SIXTY_ONE_SECONDS + ONE_SECOND, ONE_SECOND],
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
