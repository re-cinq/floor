import { expect, it } from "vitest";
import { describeOnEachStore, FIXED_NOW, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

type MetricsStores = StoreHarnessWith<"runs" | "definitions" | "records">;

const TIMEOUT_MINUTES = 20;
const ONE_MS = 1;
const REPO = "github.com/re-cinq/lore";

const WORK_LINE: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [{ id: "work", station: "worker" }, { id: "approve", station: "approver" }, { id: "done" }],
  edges: [
    { from: "work", to: "approve", on: "success" },
    { from: "approve", to: "done", on: "success" },
  ],
};
const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "worker-agent", outcomes: ["success"], needs: [], produces: [] };
const HUMAN_STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

function seedingOn(harness: MetricsStores) {
  const runs = () => harness.runs();

  async function seedLines(...lineIds: string[]): Promise<void> {
    await harness.definitions().put("station", "worker", AGENT_STATION);
    await harness.definitions().put("station", "approver", HUMAN_STATION);
    await harness.definitions().put("agent_definition", "worker-agent", { settings: { model: "claude-x", prompt: "p", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES } });
    await Promise.all(lineIds.map((lineId) => harness.definitions().put("line", lineId, WORK_LINE)));
  }

  async function startRun(lineId: string, repo: string | null = null): Promise<string> {
    const { run } = await runs().start({ lineId, repo, startItems: {} });

    return run.id;
  }

  async function openVisit(runId: string, nodeId: string, iteration = 1): Promise<string> {
    const { visit } = await runs().openVisit(runId, nodeId, iteration);

    return visit.id;
  }

  async function finishedVisit(runId: string, nodeId: string, iteration = 1): Promise<string> {
    const visitId = await openVisit(runId, nodeId, iteration);

    await runs().report(visitId, { outcome: "success" });

    return visitId;
  }

  async function deadlineOf(visitId: string): Promise<Date> {
    const visit = await runs().visit(visitId);

    return visit!.deadline as Date;
  }

  return { runs, seedLines, startRun, openVisit, finishedVisit, deadlineOf };
}

const MS_PER_SECOND = 1000;
const PIPELINE_VERSION = expect.stringMatching(/^[0-9a-f]{12}$/);
const RUN_BOUNDS = [60, 120, 240, 480, 960, 1920, 3840, 7680];
const VISIT_BOUNDS = [10, 20, 40, 80, 160, 320, 640, 1280, 2560];
const CLAIM_BOUNDS = [0.1, 0.2, 0.4, 0.8, 1.6, 3.2, 6.4, 12.8, 25.6, 51.2];

function cumulative(bounds: number[], perBucket: number[]): { upTo: number; count: number }[] {
  let total = 0;

  return bounds.map((upTo, index) => {
    total += perBucket[index] ?? 0;

    return { upTo, count: total };
  });
}

function seedingTimedOn(harness: StoreHarnessWith<"runs" | "definitions" | "records">) {
  const { seedLines, startRun } = seedingOn(harness);
  const runsAt = (moment: Date) => harness.runs(() => moment);

  async function runLasting(lineId: string, seconds: number): Promise<void> {
    const runId = await startRun(lineId);

    await runsAt(after(seconds)).fail(runId, "gave up");
  }

  async function workVisitLasting(lineId: string, seconds: number): Promise<string> {
    const runId = await startRun(lineId);
    const { visit } = await runsAt(FIXED_NOW).openVisit(runId, "work", 1);

    await runsAt(after(seconds)).report(visit.id, { outcome: "success" });

    return visit.id;
  }

  async function openWorkVisit(lineId: string): Promise<string> {
    const { visit } = await harness.runs().openVisit(await startRun(lineId), "work", 1);

    return visit.id;
  }

  async function dispatchClaimedAfter(seconds: number): Promise<string> {
    const { id } = await harness.events(() => FIXED_NOW).enqueue({ name: "work.ready", payload: {}, availableAt: FIXED_NOW });

    await harness.events(() => after(seconds)).claim({ names: ["work.ready"], limit: 1, claimedBy: "worker" });

    return id;
  }

  async function recordCalls(visitId: string, bodies: Record<string, unknown>[]): Promise<void> {
    await harness.records().append(visitId, bodies.map((body) => ({ kind: "llm_call", body, occurredAt: FIXED_NOW })));
  }

  return { seedLines, runLasting, workVisitLasting, openWorkVisit, dispatchClaimedAfter, recordCalls };
}

function after(seconds: number): Date {
  return new Date(FIXED_NOW.getTime() + Math.round(seconds * MS_PER_SECOND));
}

describeOnEachStore("RunStore.metrics", (harness) => {
  const { runs, seedLines, startRun, openVisit, finishedVisit, deadlineOf } = seedingOn(harness);
  const { runLasting, workVisitLasting, openWorkVisit, dispatchClaimedAfter, recordCalls } = seedingTimedOn(harness);

  it("gives zeros and empty series for an empty store", async () => {
    expect(await runs().metrics(FIXED_NOW)).toMatchObject({
      openRuns: 0,
      settledByOutcome: [],
      openVisits: 0,
      overdueVisits: 0,
      runsStarted: [],
      runsSettledByLine: [],
      visitsStarted: [],
      visitsFinished: [],
      visitRetries: [],
    });
  });

  it("counts a settled run under its outcome and not as open", async () => {
    await seedLines("review");
    await runs().fail(await startRun("review"), "gave up");

    expect(await runs().metrics(FIXED_NOW)).toMatchObject({
      openRuns: 0,
      settledByOutcome: [{ outcome: "error", count: 1 }],
    });
  });

  it("counts no open visit once the visit is reported", async () => {
    await seedLines("review");
    const visitId = await finishedVisit(await startRun("review"), "work");
    const deadline = await deadlineOf(visitId);

    expect(await runs().metrics(new Date(deadline.getTime() + ONE_MS))).toMatchObject({ openVisits: 0, overdueVisits: 0 });
  });

  it("counts an open visit at exactly its deadline as open and not overdue", async () => {
    await seedLines("review");
    const visitId = await openVisit(await startRun("review"), "work");

    expect(await runs().metrics(await deadlineOf(visitId))).toMatchObject({ openVisits: 1, overdueVisits: 0 });
  });

  it("counts an open visit one millisecond past its deadline as overdue", async () => {
    await seedLines("review");
    const visitId = await openVisit(await startRun("review"), "work");
    const deadline = await deadlineOf(visitId);

    expect(await runs().metrics(new Date(deadline.getTime() + ONE_MS))).toMatchObject({ openVisits: 1, overdueVisits: 1 });
  });

  it("counts no retry for a first-iteration visit", async () => {
    await seedLines("review");
    await openVisit(await startRun("review"), "work", 1);

    expect((await runs().metrics(FIXED_NOW)).visitRetries).toEqual([]);
  });

  it("counts every quantity of a mixed scene by its labels", async () => {
    await seedLines("alpha", "beta");
    const alphaRun = await startRun("alpha", REPO);
    const betaRun = await startRun("beta");
    await finishedVisit(alphaRun, "work");
    const retryId = await openVisit(alphaRun, "work", 2);
    await openVisit(alphaRun, "approve");
    await finishedVisit(betaRun, "work");
    await runs().fail(betaRun, "gave up");
    const retryDeadline = await deadlineOf(retryId);

    expect(await runs().metrics(new Date(retryDeadline.getTime() + ONE_MS))).toMatchObject({
      openRuns: 1,
      settledByOutcome: [{ outcome: "error", count: 1 }],
      openVisits: 2,
      overdueVisits: 1,
      runsStarted: [
        { labels: { line_id: "alpha", repo: REPO }, count: 1 },
        { labels: { line_id: "beta", repo: "" }, count: 1 },
      ],
      runsSettledByLine: [{ labels: { line_id: "beta", pipeline_version: PIPELINE_VERSION, outcome: "error" }, count: 1 }],
      visitsStarted: [
        { labels: { line_id: "alpha", node_id: "approve", kind: "human", repo: REPO }, count: 1 },
        { labels: { line_id: "alpha", node_id: "work", kind: "agent", repo: REPO }, count: 2 },
        { labels: { line_id: "beta", node_id: "work", kind: "agent", repo: "" }, count: 1 },
      ],
      visitsFinished: [
        { labels: { line_id: "alpha", node_id: "work", outcome: "success", kind: "agent", repo: REPO }, count: 1 },
        { labels: { line_id: "beta", node_id: "work", outcome: "success", kind: "agent", repo: "" }, count: 1 },
      ],
      visitRetries: [{ labels: { line_id: "alpha", node_id: "work" }, count: 1 }],
    });
  });

  it("orders series by code point, so pr-z comes before prb", async () => {
    await seedLines("prb", "pr-z");
    await startRun("prb");
    await startRun("pr-z");

    const { runsStarted } = await runs().metrics(FIXED_NOW);

    expect(runsStarted.map((series) => series.labels.line_id)).toEqual(["pr-z", "prb"]);
  });

  it("orders series by code point, so a fullwidth A comes before an emoji", async () => {
    await seedLines("\u{1F600}", "Ａ");
    await startRun("\u{1F600}");
    await startRun("Ａ");

    const { runsStarted } = await runs().metrics(FIXED_NOW);

    expect(runsStarted.map((series) => series.labels.line_id)).toEqual(["Ａ", "\u{1F600}"]);
  });

  it("has no run duration for an open run", async () => {
    await seedLines("review");
    await startRun("review");

    expect((await runs().metrics(FIXED_NOW)).runDurations).toEqual([]);
  });

  it("has no visit duration for an unreported visit", async () => {
    await seedLines("review");
    await openWorkVisit("review");

    expect((await runs().metrics(FIXED_NOW)).visitDurations).toEqual([]);
  });

  it("has no claim latency for an unclaimed dispatch", async () => {
    await harness.events(() => FIXED_NOW).enqueue({ name: "work.ready", payload: {}, availableAt: FIXED_NOW });

    expect((await runs().metrics(FIXED_NOW)).claimLatencies).toEqual([]);
  });

  it("has no claim latency for a claimed dispatch not yet acked", async () => {
    await dispatchClaimedAfter(1);

    expect((await runs().metrics(FIXED_NOW)).claimLatencies).toEqual([]);
  });

  it("has no cost for a reported visit with no llm_call records", async () => {
    await seedLines("review");
    await workVisitLasting("review", 1);

    expect((await runs().metrics(FIXED_NOW)).costs).toEqual([]);
  });

  it("has no missing cost for a visit with priced calls", async () => {
    await seedLines("review");
    await recordCalls(await workVisitLasting("review", 1), [{ costUsd: 0.5, usage: { input_tokens: 1, output_tokens: 1 } }]);

    expect((await runs().metrics(FIXED_NOW)).missingCost).toEqual([]);
  });

  it("has no missing cost for an unreported visit with unpriced calls", async () => {
    await seedLines("review");
    await recordCalls(await openWorkVisit("review"), [{ usage: { input_tokens: 1, output_tokens: 1 } }]);

    expect((await runs().metrics(FIXED_NOW)).missingCost).toEqual([]);
  });

  it("buckets run durations of 60s and 61s on and just past the 60s bound", async () => {
    await seedLines("review");
    await runLasting("review", 60);
    await runLasting("review", 61);

    expect((await runs().metrics(FIXED_NOW)).runDurations).toEqual([
      { labels: { line_id: "review", pipeline_version: PIPELINE_VERSION, outcome: "error" }, buckets: cumulative(RUN_BOUNDS, [1, 1]), sum: 121, count: 2 },
    ]);
  });

  it("buckets visit durations of 10s and 11s on and just past the 10s bound", async () => {
    await seedLines("review");
    await workVisitLasting("review", 10);
    await workVisitLasting("review", 11);

    expect((await runs().metrics(FIXED_NOW)).visitDurations).toEqual([
      { labels: { line_id: "review", node_id: "work", outcome: "success" }, buckets: cumulative(VISIT_BOUNDS, [1, 1]), sum: 21, count: 2 },
    ]);
  });

  it("buckets claim latencies of 0.1s and 0.101s on and just past the 0.1s bound", async () => {
    const onBound = await dispatchClaimedAfter(0.1);
    const pastBound = await dispatchClaimedAfter(0.101);
    await harness.events().ack(onBound);
    await harness.events().ack(pastBound);

    expect((await runs().metrics(FIXED_NOW)).claimLatencies).toEqual([
      { labels: {}, buckets: cumulative(CLAIM_BOUNDS, [1, 1]), sum: 0.1 + 0.101, count: 2 },
    ]);
  });

  it("sums the priced calls of one visit under its line, station, model and repo", async () => {
    await seedLines("review");
    const runId = await startRun("review", REPO);
    const { visit } = await harness.runs().openVisit(runId, "work", 1);
    await harness.runs().report(visit.id, { outcome: "success" });
    await recordCalls(visit.id, [
      { costUsd: 1.5, usage: { input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 10 } },
      { costUsd: 0.25, usage: { input_tokens: 200, output_tokens: 20 } },
    ]);

    expect((await runs().metrics(FIXED_NOW)).costs).toEqual([
      { lineId: "review", pipelineVersion: PIPELINE_VERSION, outcome: "", nodeId: "work", model: "claude-x", repo: REPO, costUsd: 1.75, tokensIn: 350, tokensCacheRead: 50, tokensOut: 30 },
    ]);
  });

  it("counts a reported agent visit whose calls state no price under its line", async () => {
    await seedLines("review");
    await recordCalls(await workVisitLasting("review", 1), [{ usage: { input_tokens: 1, output_tokens: 1 } }]);

    expect((await runs().metrics(FIXED_NOW)).missingCost).toEqual([{ lineId: "review", count: 1 }]);
  });

  it("counts a visit to a node with no station under kind none", async () => {
    await seedLines("review");
    await finishedVisit(await startRun("review", REPO), "done");

    expect((await runs().metrics(FIXED_NOW)).visitsStarted).toEqual([{ labels: { line_id: "review", node_id: "done", kind: "none", repo: REPO }, count: 1 }]);
  });

  it("prices a visit of a station with no agent settings under model and repo empty", async () => {
    await seedLines("review");
    const runId = await startRun("review");
    const { visit } = await harness.runs().openVisit(runId, "approve", 1);

    await recordCalls(visit.id, [{ costUsd: 1, usage: { input_tokens: 1, output_tokens: 1 } }]);

    expect((await runs().metrics(FIXED_NOW)).costs).toEqual([
      { lineId: "review", pipelineVersion: PIPELINE_VERSION, outcome: "", nodeId: "approve", model: "", repo: "", costUsd: 1, tokensIn: 1, tokensCacheRead: 0, tokensOut: 1 },
    ]);
  });

  it("orders run duration series by line code point, so pr-z comes before prb", async () => {
    await seedLines("prb", "pr-z");
    await runLasting("prb", 1);
    await runLasting("pr-z", 1);

    const { runDurations } = await runs().metrics(FIXED_NOW);

    expect(runDurations.map((series) => series.labels.line_id)).toEqual(["pr-z", "prb"]);
  });

  it("orders visit duration series by line code point, so pr-z comes before prb", async () => {
    await seedLines("prb", "pr-z");
    await workVisitLasting("prb", 1);
    await workVisitLasting("pr-z", 1);

    const { visitDurations } = await runs().metrics(FIXED_NOW);

    expect(visitDurations.map((series) => series.labels.line_id)).toEqual(["pr-z", "prb"]);
  });

  it("orders cost rows by line code point, so pr-z comes before prb", async () => {
    await seedLines("prb", "pr-z");
    await recordCalls(await workVisitLasting("prb", 1), [{ costUsd: 1, usage: { input_tokens: 1, output_tokens: 1 } }]);
    await recordCalls(await workVisitLasting("pr-z", 1), [{ costUsd: 1, usage: { input_tokens: 1, output_tokens: 1 } }]);

    const { costs } = await runs().metrics(FIXED_NOW);

    expect(costs.map((row) => row.lineId)).toEqual(["pr-z", "prb"]);
  });

  it("orders missing cost counts by line code point, so pr-z comes before prb", async () => {
    await seedLines("prb", "pr-z");
    await recordCalls(await workVisitLasting("prb", 1), [{ usage: { input_tokens: 1, output_tokens: 1 } }]);
    await recordCalls(await workVisitLasting("pr-z", 1), [{ usage: { input_tokens: 1, output_tokens: 1 } }]);

    const { missingCost } = await runs().metrics(FIXED_NOW);

    expect(missingCost.map((count) => count.lineId)).toEqual(["pr-z", "prb"]);
  });
}, { needs: ["runs", "definitions", "records"] });
