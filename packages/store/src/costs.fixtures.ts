// The seeding helpers share one closure over the harness, which is why the function is long.
/* eslint-disable max-lines-per-function */
import type { StoreHarnessWith } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

export type CostStores = StoreHarnessWith<"runs" | "definitions" | "records" | "costs">;

export const needs = { needs: ["runs" as const, "definitions" as const, "records" as const, "costs" as const] };

export const DAY_1 = new Date("2026-01-01T00:00:00Z");
export const DAY_2 = new Date("2026-01-02T00:00:00Z");

interface CostTokens {
  tokensIn: number;
  tokensOut: number;
}

export function agentStationId(lineId: string): string {
  return `${lineId}-station`;
}

export function seedingOn(harness: CostStores) {
  async function seedAgentLine(lineId: string, model: string): Promise<void> {
    const stationId = agentStationId(lineId);
    const agentDefinitionId = `${lineId}-agent`;
    const line: LineBody = {
      entry: "review",
      exit: "done",
      args: {},
      nodes: [{ id: "review", station: stationId }, { id: "done" }],
      edges: [{ from: "review", to: "done", on: "success" }],
    };
    const station: StationBody = { kind: "agent", agentDefinition: agentDefinitionId, outcomes: ["success"], needs: [], produces: [] };

    await harness.definitions().put("line", lineId, line);
    await harness.definitions().put("station", stationId, station);
    await harness.definitions().put("agent_definition", agentDefinitionId, { settings: { model, prompt: "p", image: "img:1", timeoutMinutes: 20 } });
  }

  async function seedHumanLine(): Promise<void> {
    const line: LineBody = {
      entry: "approve",
      exit: "done",
      args: {},
      nodes: [{ id: "approve", station: "approve" }, { id: "done" }],
      edges: [{ from: "approve", to: "done", on: "success" }],
    };
    const station: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

    await harness.definitions().put("line", "human-line", line);
    await harness.definitions().put("station", "approve", station);
  }

  async function openReportedVisit(lineId: string, nodeId: string, repo: string, moment: Date): Promise<string> {
    const runs = harness.runs(() => moment);
    const { run } = await runs.start({ lineId, repo, startItems: {} });
    const { visit } = await runs.openVisit(run.id, nodeId, 1);

    await runs.report(visit.id, { outcome: "success" });

    return visit.id;
  }

  const openAgentVisit = (lineId: string, repo: string, moment: Date) => openReportedVisit(lineId, "review", repo, moment);

  async function recordCost(visitId: string, costUsd: number, moment: Date, tokens: CostTokens = { tokensIn: 0, tokensOut: 0 }): Promise<void> {
    const usage = { input_tokens: tokens.tokensIn, output_tokens: tokens.tokensOut };

    await harness.records().append(visitId, [{ kind: "llm_call", body: { costUsd, usage }, occurredAt: moment }]);
  }

  return {
    seedAgentLine,
    seedHumanLine,
    openAgentVisit,
    openHumanVisit: (repo: string, moment: Date) => openReportedVisit("human-line", "approve", repo, moment),
    recordCost,
    async runOf(visitId: string): Promise<string> {
      const visit = await harness.runs().visit(visitId);

      return visit!.runId;
    },
    async twoLinesWithCost(model = "claude-x"): Promise<void> {
      await seedAgentLine("line-a", model);
      await seedAgentLine("line-b", model);
      await recordCost(await openAgentVisit("line-a", "r", DAY_1), 1, DAY_1);
      await recordCost(await openAgentVisit("line-b", "r", DAY_1), 2, DAY_1);
    },
  };
}
