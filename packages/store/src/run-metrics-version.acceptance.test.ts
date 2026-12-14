import { expect, it } from "vitest";
import { describeOnEachStore, FIXED_NOW, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

type VersionMetricsStores = StoreHarnessWith<"runs" | "definitions" | "records">;

const PIPELINE_VERSION_LENGTH = 12;
const RUN_SECONDS = 90;
const MS_PER_SECOND = 1000;
const RUN_BOUNDS = [60, 120, 240, 480, 960, 1920, 3840, 7680];
const SETTLED_WITHIN_TWO_MINUTES = RUN_BOUNDS.map((upTo) => ({ upTo, count: upTo >= 120 ? 1 : 0 }));

const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "worker-agent", outcomes: ["success"], needs: [], produces: [] };

function seedingOn(harness: VersionMetricsStores) {
  const settlesAfter = (seconds: number) => harness.runs(() => new Date(FIXED_NOW.getTime() + seconds * MS_PER_SECOND));

  async function putReviewLoop(extraNodeCount: number): Promise<void> {
    const extraNodes = Array.from({ length: extraNodeCount }, (unused, index) => ({ id: `extra-${index}`, station: "worker" }));
    const line: LineBody = {
      entry: "work",
      exit: "done",
      args: {},
      nodes: [{ id: "work", station: "worker" }, ...extraNodes, { id: "done" }],
      edges: [{ from: "work", to: "done", on: "success" }],
    };

    await harness.definitions().put("station", "worker", AGENT_STATION);
    await harness.definitions().put("agent_definition", "worker-agent", { settings: { model: "claude-x", prompt: "p", image: "img:1", timeoutMinutes: 20 } });
    await harness.definitions().put("line", "review-loop", line);
  }

  async function runWithOneCall({ settles }: { settles: boolean }): Promise<string> {
    const { run } = await harness.runs().start({ lineId: "review-loop", repo: null, startItems: {} });
    const { visit } = await harness.runs().openVisit(run.id, "work", 1);

    await harness.records().append(visit.id, [{ kind: "llm_call", body: { costUsd: 1, usage: { input_tokens: 10, output_tokens: 1 } }, occurredAt: FIXED_NOW }]);
    if (settles) await settlesAfter(RUN_SECONDS).fail(run.id, "gave up");

    return run.lineHash.slice(0, PIPELINE_VERSION_LENGTH);
  }

  return { putReviewLoop, runWithOneCall };
}

function settledSeries(pipelineVersion: string, count: number) {
  return { labels: { line_id: "review-loop", pipeline_version: pipelineVersion, outcome: "error" }, count };
}

function durationSeries(pipelineVersion: string, count: number) {
  return { labels: { line_id: "review-loop", pipeline_version: pipelineVersion, outcome: "error" }, sum: RUN_SECONDS * count, count };
}

function costRow(pipelineVersion: string, runs: number, outcome = "error") {
  return { lineId: "review-loop", pipelineVersion, outcome, nodeId: "work", model: "claude-x", repo: "", costUsd: runs, tokensIn: 10 * runs, tokensCacheRead: 0, tokensOut: runs };
}

describeOnEachStore("RunStore.metrics pipeline_version", (harness) => {
  const { putReviewLoop, runWithOneCall } = seedingOn(harness);

  it("tells two settled runs of review-loop under two line versions apart in settled runs, durations and costs", async () => {
    await putReviewLoop(0);
    const first = await runWithOneCall({ settles: true });
    await putReviewLoop(1);
    const second = await runWithOneCall({ settles: true });
    const [lower, higher] = [first, second].sort();

    const { runsSettledByLine, runDurations, costs } = await harness.runs().metrics(FIXED_NOW);

    expect({ versionsDiffer: first !== second, runsSettledByLine, runDurations, costs }).toMatchObject({
      versionsDiffer: true,
      runsSettledByLine: [settledSeries(lower!, 1), settledSeries(higher!, 1)],
      runDurations: [lower!, higher!].map((version) => ({ ...durationSeries(version, 1), buckets: SETTLED_WITHIN_TWO_MINUTES })),
      costs: [costRow(lower!, 1), costRow(higher!, 1)],
    });
  });

  it("gives two settled runs under one hash a single series with count 2", async () => {
    await putReviewLoop(0);
    const version = await runWithOneCall({ settles: true });
    await runWithOneCall({ settles: true });

    const { runsSettledByLine, runDurations, costs } = await harness.runs().metrics(FIXED_NOW);

    expect({ runsSettledByLine, runDurations, costs }).toMatchObject({
      runsSettledByLine: [settledSeries(version, 2)],
      runDurations: [durationSeries(version, 2)],
      costs: [costRow(version, 2)],
    });
  });

  it("labels the cost of an open run with its own version and leaves it out of settled runs and durations", async () => {
    await putReviewLoop(0);
    const version = await runWithOneCall({ settles: false });

    expect(await harness.runs().metrics(FIXED_NOW)).toMatchObject({ runsSettledByLine: [], runDurations: [], costs: [costRow(version, 1, "")] });
  });
}, { needs: ["runs", "definitions", "records"] });
