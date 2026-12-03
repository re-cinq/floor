import { describe, expect, it } from "vitest";
import type { StationBody } from "@floor/store";
import { REVIEW_MODE_LINE, REVIEW_MODE_STATION } from "./review-mode-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

const REVIEW_AND_SUMMARY_STATION: StationBody = {
  ...REVIEW_MODE_STATION,
  produces: [...REVIEW_MODE_STATION.produces, { name: "summary", kind: "value" }],
};

const REVIEWER = { settings: { model: "claude-sonnet-5", prompt: "Review it.", image: "img:1", timeoutMinutes: 20 } };

async function agentEndedSaying(resultText: string, station: StationBody = REVIEW_MODE_STATION) {
  const { definitions, runs } = deps();

  await Promise.all([definitions.put("line", "review", REVIEW_MODE_LINE), definitions.put("station", "review", station), definitions.put("agent_definition", "reviewer", REVIEWER)]);
  const { run } = await runs.start({ lineId: "review", repo: "r", startItems: {} });

  await loop().pass();
  const [visit] = await runs.visits(run.id);
  const events = [
    { type: "result", result: resultText, is_error: false, total_cost_usd: 0.1, num_turns: 1 },
    { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 },
  ];

  for (const event of events) await injectJson(server(), { method: "POST", url: `/station-runs/${visit!.id}/sink`, headers: authHeaders(), payload: { source: { agent: "a" }, event } });
  await loop().pass();

  return runs.visit(visit!.id);
}

describe("POST /station-runs/:id/sink, a value outside the produce's enum", () => {
  it("fails the visit naming the allowed values when the agent reports review_mode full", async () => {
    const visit = await agentEndedSaying('LORE_NODE_RESULT: {"outcome":"success","produced":{"review_mode":"full"}}');

    expect(visit!.report).toEqual({ outcome: "failed", error: `review_mode cannot be full: station review allows links_only, whole_diff` });
  });

  it.each([
    {
      name: "keeps the report a success when the agent reports review_mode links_only",
      station: REVIEW_MODE_STATION,
      produced: { review_mode: "links_only" },
      report: { outcome: "success", produced: { review_mode: "links_only" } },
    },
    {
      name: "keeps both values when review_mode whole_diff and the enum-free summary full",
      station: REVIEW_AND_SUMMARY_STATION,
      produced: { review_mode: "whole_diff", summary: "full" },
      report: { outcome: "success", produced: { review_mode: "whole_diff", summary: "full" } },
    },
    {
      name: "fails the visit on review_mode 3, a number, before checking the enum",
      station: REVIEW_MODE_STATION,
      produced: { review_mode: 3 },
      report: { outcome: "failed", error: "produced review_mode is 3, not text" },
    },
    {
      name: "drops the fine summary when review_mode full fails the visit",
      station: REVIEW_AND_SUMMARY_STATION,
      produced: { review_mode: "full", summary: "fine" },
      report: { outcome: "failed", error: "review_mode cannot be full: station review allows links_only, whole_diff" },
    },
  ])("$name", async ({ station, produced, report }) => {
    const visit = await agentEndedSaying(`LORE_NODE_RESULT: ${JSON.stringify({ outcome: "success", produced })}`, station);

    expect(visit!.report).toEqual(report);
  });
});
