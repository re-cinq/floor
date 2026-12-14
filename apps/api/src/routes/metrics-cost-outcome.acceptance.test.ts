import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { BASE_TIME_MS, openMemoryFloor, openPostgresFloor, seriesBlock, type FloorHarness } from "./metrics-floor.fixtures.js";

const HTTP_OK = 200;
const PIPELINE_VERSION_LENGTH = 12;
const RETRY_ITERATION_TWO = 2;

const SPLIT_CASES = {
  success: { cost: 0.5, input: 60, cacheRead: 40, totalIn: 100, output: 20 },
  cancelled: { cost: 0.25, input: 30, cacheRead: 10, totalIn: 40, output: 10 },
  open: { cost: 0.125, input: 15, cacheRead: 5, totalIn: 20, output: 5 },
  totalCost: 0.875,
};

const RAW_FAILURE_CASES = {
  failed: { cost: 0.75, input: 70, output: 30 },
  firstRetry: { cost: 0.25, input: 20, output: 10 },
  secondRetry: { cost: 0.125, input: 10, output: 5 },
  iterationMaxCost: 0.375,
  iterationMaxIn: 30,
  iterationMaxOut: 15,
};

const WORKER_STATION: StationBody = {
  kind: "service",
  outcomes: ["success", "failed"],
  needs: [],
  produces: [],
};

const REVIEW_LOOP: LineBody = {
  entry: "work",
  exit: "done",
  fail: "halt",
  args: {},
  nodes: [{ id: "work", station: "worker" }, { id: "done" }, { id: "halt" }],
  edges: [
    { from: "work", to: "done", on: "success" },
    { from: "work", to: "halt", on: "failed" },
  ],
};

const RETRY_LOOP: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [{ id: "work", station: "worker" }, { id: "done" }],
  edges: [
    { from: "work", to: "work", on: "failed", iterationMax: 1 },
    { from: "work", to: "done", on: "success" },
  ],
};

interface UsageInput {
  costUsd: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

describe("GET /metrics cost and token outcome labels", () => {
  it.each([
    { store: "memory", open: openMemoryFloor },
    { store: "postgres", open: openPostgresFloor },
  ])("splits floor_cost_usd_total and floor_tokens_total by run outcome including empty for open runs on $store", async ({ open }) => {
    const { seeded: version, statusCode, cost, tokens } = await runAndScrape(open, seedSplitOutcomes);

    expect({
      statusCode,
      costType: cost.typeLine,
      cost: cost.sampleLines,
      costSum: sumSampleValues(cost.sampleLines),
      tokensType: tokens.typeLine,
      tokens: tokens.sampleLines,
    }).toEqual({
      statusCode: HTTP_OK,
      costType: "# TYPE floor_cost_usd_total gauge",
      cost: [
        `floor_cost_usd_total{${labelsOf("review-loop", version, "")}} ${SPLIT_CASES.open.cost}`,
        `floor_cost_usd_total{${labelsOf("review-loop", version, "cancelled")}} ${SPLIT_CASES.cancelled.cost}`,
        `floor_cost_usd_total{${labelsOf("review-loop", version, "success")}} ${SPLIT_CASES.success.cost}`,
      ],
      costSum: SPLIT_CASES.totalCost,
      tokensType: "# TYPE floor_tokens_total gauge",
      tokens: [
        `floor_tokens_total{${labelsOf("review-loop", version, "")},kind="in"} ${SPLIT_CASES.open.totalIn}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "cancelled")},kind="in"} ${SPLIT_CASES.cancelled.totalIn}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "success")},kind="in"} ${SPLIT_CASES.success.totalIn}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "")},kind="cache_read"} ${SPLIT_CASES.open.cacheRead}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "cancelled")},kind="cache_read"} ${SPLIT_CASES.cancelled.cacheRead}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "success")},kind="cache_read"} ${SPLIT_CASES.success.cacheRead}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "")},kind="out"} ${SPLIT_CASES.open.output}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "cancelled")},kind="out"} ${SPLIT_CASES.cancelled.output}`,
        `floor_tokens_total{${labelsOf("review-loop", version, "success")},kind="out"} ${SPLIT_CASES.success.output}`,
      ],
    });
  });

  it.each([
    { store: "memory", open: openMemoryFloor },
    { store: "postgres", open: openPostgresFloor },
  ])("exposes raw settled outcomes failed and iteration_max on floor_cost_usd_total and floor_tokens_total on $store", async ({ open }) => {
    const { seeded: { failVersion, retryVersion }, statusCode, cost, tokens } = await runAndScrape(open, seedRawFailureOutcomes);

    expect({
      statusCode,
      cost: cost.sampleLines,
      tokens: tokens.sampleLines,
    }).toEqual({
      statusCode: HTTP_OK,
      cost: [
        `floor_cost_usd_total{${labelsOf("fail-loop", failVersion, "failed")}} ${RAW_FAILURE_CASES.failed.cost}`,
        `floor_cost_usd_total{${labelsOf("retry-loop", retryVersion, "iteration_max")}} ${RAW_FAILURE_CASES.iterationMaxCost}`,
      ],
      tokens: [
        `floor_tokens_total{${labelsOf("fail-loop", failVersion, "failed")},kind="in"} ${RAW_FAILURE_CASES.failed.input}`,
        `floor_tokens_total{${labelsOf("retry-loop", retryVersion, "iteration_max")},kind="in"} ${RAW_FAILURE_CASES.iterationMaxIn}`,
        `floor_tokens_total{${labelsOf("fail-loop", failVersion, "failed")},kind="cache_read"} 0`,
        `floor_tokens_total{${labelsOf("retry-loop", retryVersion, "iteration_max")},kind="cache_read"} 0`,
        `floor_tokens_total{${labelsOf("fail-loop", failVersion, "failed")},kind="out"} ${RAW_FAILURE_CASES.failed.output}`,
        `floor_tokens_total{${labelsOf("retry-loop", retryVersion, "iteration_max")},kind="out"} ${RAW_FAILURE_CASES.iterationMaxOut}`,
      ],
    });
  });
});

async function runAndScrape<Seeded>(open: () => Promise<FloorHarness>, seed: (harness: FloorHarness) => Promise<Seeded>) {
  const harness = await open();

  try {
    const seeded = await seed(harness);
    const response = await harness.server.inject({ method: "GET", url: "/metrics" });

    return {
      seeded,
      statusCode: response.statusCode,
      cost: seriesBlock(response.payload, "floor_cost_usd_total"),
      tokens: seriesBlock(response.payload, "floor_tokens_total"),
    };
  } finally {
    await harness.close();
  }
}

async function seedSplitOutcomes(harness: FloorHarness): Promise<string> {
  const { deps, advance } = harness;
  const { definitions, runs } = deps;

  await definitions.put("station", "worker", WORKER_STATION);
  await definitions.put("line", "review-loop", REVIEW_LOOP);

  const succeeded = await startWorkRun(harness, "review-loop", 1, {
    costUsd: SPLIT_CASES.success.cost,
    inputTokens: SPLIT_CASES.success.input,
    cacheReadTokens: SPLIT_CASES.success.cacheRead,
    outputTokens: SPLIT_CASES.success.output,
  });
  advance();
  await runs.report(succeeded.visitId, { outcome: "success" });

  const cancelled = await startWorkRun(harness, "review-loop", 1, {
    costUsd: SPLIT_CASES.cancelled.cost,
    inputTokens: SPLIT_CASES.cancelled.input,
    cacheReadTokens: SPLIT_CASES.cancelled.cacheRead,
    outputTokens: SPLIT_CASES.cancelled.output,
  });
  advance();
  await runs.cancel(cancelled.runId, "stopped");

  await startWorkRun(harness, "review-loop", 1, {
    costUsd: SPLIT_CASES.open.cost,
    inputTokens: SPLIT_CASES.open.input,
    cacheReadTokens: SPLIT_CASES.open.cacheRead,
    outputTokens: SPLIT_CASES.open.output,
  });

  return succeeded.pipelineVersion;
}

async function seedRawFailureOutcomes(harness: FloorHarness): Promise<{ failVersion: string; retryVersion: string }> {
  const { deps, advance } = harness;
  const { definitions, runs } = deps;

  await definitions.put("station", "worker", WORKER_STATION);
  await definitions.put("line", "fail-loop", REVIEW_LOOP);
  await definitions.put("line", "retry-loop", RETRY_LOOP);

  const failedRun = await startWorkRun(harness, "fail-loop", 1, {
    costUsd: RAW_FAILURE_CASES.failed.cost,
    inputTokens: RAW_FAILURE_CASES.failed.input,
    cacheReadTokens: 0,
    outputTokens: RAW_FAILURE_CASES.failed.output,
  });
  advance();
  await runs.report(failedRun.visitId, { outcome: "failed", error: "boom" });

  const firstAttempt = await startWorkRun(harness, "retry-loop", 1, {
    costUsd: RAW_FAILURE_CASES.firstRetry.cost,
    inputTokens: RAW_FAILURE_CASES.firstRetry.input,
    cacheReadTokens: 0,
    outputTokens: RAW_FAILURE_CASES.firstRetry.output,
  });
  advance();
  await runs.report(firstAttempt.visitId, { outcome: "failed", error: "first" });

  const secondVisit = await openWorkVisit(harness, firstAttempt.runId, RETRY_ITERATION_TWO, {
    costUsd: RAW_FAILURE_CASES.secondRetry.cost,
    inputTokens: RAW_FAILURE_CASES.secondRetry.input,
    cacheReadTokens: 0,
    outputTokens: RAW_FAILURE_CASES.secondRetry.output,
  });
  advance();
  await runs.report(secondVisit, { outcome: "failed", error: "second" });

  return {
    failVersion: failedRun.pipelineVersion,
    retryVersion: firstAttempt.pipelineVersion,
  };
}

async function startWorkRun(harness: FloorHarness, lineId: string, iteration: number, usage: UsageInput): Promise<{ runId: string; visitId: string; pipelineVersion: string }> {
  const { runs } = harness.deps;
  const { run } = await runs.start({ lineId, repo: null, startItems: {} });
  const visitId = await openWorkVisit(harness, run.id, iteration, usage);
  const { lineHash } = run;

  return { runId: run.id, visitId, pipelineVersion: lineHash.slice(0, PIPELINE_VERSION_LENGTH) };
}

async function openWorkVisit(harness: FloorHarness, runId: string, iteration: number, usage: UsageInput): Promise<string> {
  const { deps, advance } = harness;
  const { runs } = deps;

  advance();
  const { visit } = await runs.openVisit(runId, "work", iteration);
  await recordWorkCall(harness, visit.id, usage);

  return visit.id;
}

async function recordWorkCall(harness: FloorHarness, visitId: string, usage: UsageInput): Promise<void> {
  const { records } = harness.deps;

  await records.append(visitId, [
    {
      kind: "llm_call",
      body: {
        costUsd: usage.costUsd,
        models: {
          sonnet: {
            cost_usd: usage.costUsd,
            input_tokens: usage.inputTokens,
            cache_read_input_tokens: usage.cacheReadTokens,
            output_tokens: usage.outputTokens,
          },
        },
      },
      occurredAt: new Date(BASE_TIME_MS),
    },
  ]);
}

function labelsOf(lineId: string, pipelineVersion: string, outcome: string): string {
  return `line_id="${lineId}",pipeline_version="${pipelineVersion}",outcome="${outcome}",node_id="work",model="sonnet",repo=""`;
}

function sumSampleValues(lines: string[]): number {
  return lines.reduce((total, line) => total + Number(line.slice(line.lastIndexOf(" ") + 1)), 0);
}
