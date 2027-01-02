import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { openMemoryFloor, openPostgresFloor, seriesBlock, type FloorHarness } from "./metrics-floor.fixtures.js";

const HTTP_OK = 200;
const TWENTY_MINUTES_MS = 20 * 60_000;
const NEXT_DAY_11_MS = 25 * 3_600_000;

const WAIT_BOUNDS = Array.from({ length: 13 }, (unused, index) => 60 * 2 ** index);
const WAITS_SECONDS = [1200, 90_000, 1200];

const OUTCOMES = ["approved", "changes_requested"];
const HUMAN: StationBody = { kind: "human", outcomes: OUTCOMES, needs: [], produces: [] };
const AGENT: StationBody = { kind: "service", outcomes: OUTCOMES, needs: [], produces: [] };

async function seedGates({ deps, setTime }: FloorHarness): Promise<void> {
  await deps.definitions.put("station", "reviewer", HUMAN);
  await deps.definitions.put("station", "bot", AGENT);
  await deps.definitions.put("line", "review-loop", gateLine("reviewer"));
  await deps.definitions.put("line", "bot-loop", gateLine("bot"));

  async function open(lineId: string): Promise<{ runId: string; visitId: string }> {
    setTime(0);
    const runId = (await deps.runs.start({ lineId, repo: null, startItems: {} })).run.id;
    const { visit } = await deps.runs.openVisit(runId, "approve", 1);

    return { runId, visitId: visit.id };
  }

  async function answer(lineId: string, outcome: string, answeredAtMs: number): Promise<void> {
    const { visitId } = await open(lineId);

    setTime(answeredAtMs);
    await deps.runs.report(visitId, { outcome });
  }

  await answer("review-loop", "approved", TWENTY_MINUTES_MS);
  await answer("review-loop", "approved", NEXT_DAY_11_MS);
  await answer("review-loop", "changes_requested", TWENTY_MINUTES_MS);
  await answer("bot-loop", "approved", TWENTY_MINUTES_MS);
  const { runId } = await open("review-loop");

  await deps.runs.cancel(runId, "cancelled by caller");
}

const GATE = 'line_id="review-loop",node_id="approve"';

describe("GET /metrics human gate metrics", () => {
  it.each([
    { store: "memory", open: openMemoryFloor },
    { store: "postgres", open: openPostgresFloor },
  ])("exposes floor_human_wait_seconds as a histogram and floor_human_verdicts_total as a gauge in Prometheus text on $store", async ({ open }) => {
    const harness = await open();

    try {
      await seedGates(harness);
      const response = await harness.server.inject({ method: "GET", url: "/metrics" });

      expect({
        statusCode: response.statusCode,
        waits: seriesBlock(response.payload, "floor_human_wait_seconds"),
        verdicts: seriesBlock(response.payload, "floor_human_verdicts_total"),
      }).toEqual({
        statusCode: HTTP_OK,
        waits: {
          typeLine: "# TYPE floor_human_wait_seconds histogram",
          sampleLines: [
            ...[...WAIT_BOUNDS.map((bound): [string, number] => [String(bound), WAITS_SECONDS.filter((wait) => wait <= bound).length]), ["+Inf", WAITS_SECONDS.length]].map(
              ([bound, count]) => `floor_human_wait_seconds_bucket{${GATE},le="${bound}"} ${count}`,
            ),
            `floor_human_wait_seconds_sum{${GATE}} 92400`,
            `floor_human_wait_seconds_count{${GATE}} 3`,
          ],
        },
        verdicts: {
          typeLine: "# TYPE floor_human_verdicts_total gauge",
          sampleLines: [`floor_human_verdicts_total{${GATE},outcome="approved"} 2`, `floor_human_verdicts_total{${GATE},outcome="changes_requested"} 1`],
        },
      });
    } finally {
      await harness.close();
    }
  });
});

function gateLine(station: string): LineBody {
  return {
    entry: "approve",
    exit: "done",
    args: {},
    nodes: [{ id: "approve", station }, { id: "done" }],
    edges: OUTCOMES.map((on) => ({ from: "approve", to: "done", on })),
  };
}
