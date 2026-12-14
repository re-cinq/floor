// The cost series and missing-cost counts of GET /metrics over the runs and records in memory, as pure functions: what costSeries and missingCostByLine in costs.ts compute, in the same order.

import { COST_DECIMALS, type CostSeriesRow, type MissingCostCount } from "./costs.js";
import { isMissingCost, modelCostRows, visitCostRows } from "./memory-cost-fold.js";
import type { StoredVisit } from "./memory-open-visit.js";
import { compareByLabels } from "./memory-collation.js";
import { runForVisit, runsById } from "./memory-run-state.js";
import { countSeries } from "./memory-run-metrics.js";
import { pipelineVersionOf } from "./pipeline-version.js";
import type { StationRunRecord } from "./records.js";
import type { Run } from "./types.js";

export interface CostScene {
  runs: Run[];
  visits: StoredVisit[];
  trails: Map<string, StationRunRecord[]>;
}

interface ScenedVisit {
  run: Run;
  visit: StoredVisit;
  trail: StationRunRecord[];
}

const COST_LABELS = ["line_id", "pipeline_version", "outcome", "node_id", "model", "repo"];

export function costSeriesOf(scene: CostScene): CostSeriesRow[] {
  const groups = new Map<string, CostSeriesRow>();

  for (const row of calledVisits(scene).flatMap(costRowsOf)) addToGroup(groups, row);

  return [...groups.values()].sort(byCostLabels).map((group) => ({ ...group, costUsd: Number(group.costUsd.toFixed(COST_DECIMALS)) }));
}

export function missingCostOf(scene: CostScene): MissingCostCount[] {
  const missing = calledVisits(scene).filter(({ visit, trail }) => isMissingCost(visit, visitCostRows(trail)[0]!));

  return countSeries(missing.map(({ run }) => ({ line_id: run.lineId })), ["line_id"]).map(({ labels, count }) => ({ lineId: labels.line_id!, count }));
}

function calledVisits({ runs, visits, trails }: CostScene): ScenedVisit[] {
  const byId = runsById(runs);
  const scened = visits.map((visit) => ({ run: runForVisit(byId, visit), visit, trail: trails.get(visit.id) ?? [] }));

  return scened.filter(({ trail }) => hasLlmCall(trail));
}

/** A visit with no llm_call record may not have called a model: the metrics rule leaves it out, where the costs summary counts it. */
function hasLlmCall(trail: StationRunRecord[]): boolean {
  return trail.some(({ kind }) => kind === "llm_call");
}

function costRowsOf({ run, visit, trail }: ScenedVisit): CostSeriesRow[] {
  return modelCostRows(trail).map((row) => ({
    lineId: run.lineId,
    pipelineVersion: pipelineVersionOf(run.lineHash),
    outcome: run.outcome ?? "",
    nodeId: visit.nodeId,
    model: row.model ?? visit.agentSettings?.model ?? "",
    repo: run.repo ?? "",
    costUsd: pricedOrZero(row.costUsd),
    tokensIn: pricedOrZero(row.tokensIn),
    tokensCacheRead: pricedOrZero(row.tokensCacheRead),
    tokensOut: pricedOrZero(row.tokensOut),
  }));
}

function pricedOrZero(amount: number | null): number {
  return amount ?? 0;
}

function addToGroup(groups: Map<string, CostSeriesRow>, row: CostSeriesRow): void {
  const key = JSON.stringify(costLabels(row));
  const group = groups.get(key);

  groups.set(key, group ? addedUp(group, row) : row);
}

function addedUp(group: CostSeriesRow, row: CostSeriesRow): CostSeriesRow {
  return {
    ...group,
    costUsd: group.costUsd + row.costUsd,
    tokensIn: group.tokensIn + row.tokensIn,
    tokensCacheRead: group.tokensCacheRead + row.tokensCacheRead,
    tokensOut: group.tokensOut + row.tokensOut,
  };
}

function byCostLabels(left: CostSeriesRow, right: CostSeriesRow): number {
  return compareByLabels(costLabels(left), costLabels(right), COST_LABELS);
}

function costLabels({ lineId, pipelineVersion, outcome, nodeId, model, repo }: CostSeriesRow): Record<string, string> {
  return { line_id: lineId, pipeline_version: pipelineVersion, outcome, node_id: nodeId, model, repo };
}
