import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { BASE_TIME_MS, openMemoryFloor, openPostgresFloor, seriesBlock, type FloorHarness } from "./metrics-floor.fixtures.js";

const HTTP_OK = 200;
const PIPELINE_VERSION_LENGTH = 12;

const SERVICE: StationBody = {
  kind: "service",
  outcomes: ["success", "failed"],
  needs: [],
  produces: [],
};

interface SeededVersions {
  first: string;
  second: string;
}

const BARE_LINE: LineBody = { entry: "work", exit: "done", args: {}, nodes: [], edges: [{ from: "work", to: "done", on: "success" }] };

async function seedTwoVersions({ deps, advance }: FloorHarness): Promise<SeededVersions> {
  await deps.definitions.put("station", "worker", SERVICE);

  async function settledRunUnder(line: LineBody): Promise<string> {
    await deps.definitions.put("line", "review-loop", line);
    const { run } = await deps.runs.start({ lineId: "review-loop", repo: null, startItems: {} });

    advance();
    const { visit } = await deps.runs.openVisit(run.id, "work", 1);

    await deps.records.append(visit.id, [{ kind: "llm_call", body: { costUsd: 0.5, models: { sonnet: { cost_usd: 0.5, input_tokens: 10, output_tokens: 2 } } }, occurredAt: new Date(BASE_TIME_MS) }]);
    advance();
    await deps.runs.report(visit.id, { outcome: "success" });

    return run.lineHash.slice(0, PIPELINE_VERSION_LENGTH);
  }

  const first = await settledRunUnder(reviewLoop(0));
  const second = await settledRunUnder(reviewLoop(1));

  return { first, second };
}

describe("GET /metrics pipeline_version", () => {
  it.each([
    { store: "memory", open: openMemoryFloor },
    { store: "postgres", open: openPostgresFloor },
  ])("labels runs settled, run duration and cost with each run's pipeline_version in Prometheus text on $store", async ({ open }) => {
    const harness = await open();

    try {
      const { first, second } = await seedTwoVersions(harness);
      const [lower, higher] = [first, second].sort();
      const response = await harness.server.inject({ method: "GET", url: "/metrics" });
      const settled = seriesBlock(response.payload, "floor_runs_settled_by_line_total");
      const cost = seriesBlock(response.payload, "floor_cost_usd_total");

      expect({
        statusCode: response.statusCode,
        versionsDiffer: first !== second,
        settledType: settled.typeLine,
        settled: settled.sampleLines,
        durationCounts: seriesBlock(response.payload, "floor_run_duration_seconds").typeLine,
        durationLines: countLinesOf(response.payload, "floor_run_duration_seconds_count"),
        costType: cost.typeLine,
        cost: cost.sampleLines,
      }).toEqual({
        statusCode: HTTP_OK,
        versionsDiffer: true,
        settledType: "# TYPE floor_runs_settled_by_line_total gauge",
        settled: [lower!, higher!].map((version) => `floor_runs_settled_by_line_total{line_id="review-loop",pipeline_version="${version}",outcome="success"} 1`),
        durationCounts: "# TYPE floor_run_duration_seconds histogram",
        durationLines: [lower!, higher!].map((version) => `floor_run_duration_seconds_count{line_id="review-loop",pipeline_version="${version}",outcome="success"} 1`),
        costType: "# TYPE floor_cost_usd_total gauge",
        cost: [lower!, higher!].map((version) => `floor_cost_usd_total{line_id="review-loop",pipeline_version="${version}",outcome="success",node_id="work",model="sonnet",repo=""} 0.5`),
      });
    } finally {
      await harness.close();
    }
  });
});

function reviewLoop(extraNodeCount: number): LineBody {
  const nodes = Array.from({ length: extraNodeCount + 1 }, (unused, index) => ({ id: index === 0 ? "work" : `extra-${index}`, station: "worker" }));

  return { ...BARE_LINE, nodes: [...nodes, { id: "done" }] };
}

function countLinesOf(text: string, metricName: string): string[] {
  return text.split("\n").filter((line) => line.startsWith(`${metricName}{`));
}
