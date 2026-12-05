// The cost rows of a visit's records, and the rollup of those rows: the in-memory twin of the totals CTEs and the final select in costs.ts.

import { COST_DECIMALS, type CostsRow } from "./costs.js";
import { namesModels, type LlmCallBody, type TokenCounts } from "./llm-call.js";
import { compareText } from "./memory-collation.js";
import type { StoredVisit } from "./memory-open-visit.js";
import type { StationRunRecord } from "./records.js";

/** What a visit counted, under one model or under none. Null costs are a price not stated. */
export interface CostRow {
  model: string | null;
  costUsd: number | null;
  tokensIn: number | null;
  tokensCacheRead: number | null;
  tokensOut: number | null;
}

/** A cost row, the visit it counted for, and the models that visit left unpriced. */
export interface VisitCost {
  key: string | null;
  visit: StoredVisit;
  row: CostRow;
  unpriced: string[];
}

const NOTHING_COUNTED: CostRow = { model: null, costUsd: null, tokensIn: null, tokensCacheRead: null, tokensOut: null };

/** One row a visit: what its llm_call records summed to, and a visit with none is a row of nulls. */
export function visitCostRows(trail: StationRunRecord[]): CostRow[] {
  const calls = llmCallsOf(trail);

  if (calls.length === 0) return [NOTHING_COUNTED];

  const costs = presentOf(calls.map(({ costUsd }) => costUsd));

  return [
    {
      model: null,
      costUsd: costs.length === 0 ? null : sumOf(costs),
      tokensIn: sumOf(calls.map(({ usage }) => tokensInOf(usage))),
      tokensCacheRead: sumOf(calls.map(({ usage }) => usage?.cache_read_input_tokens ?? 0)),
      tokensOut: sumOf(calls.map(({ usage }) => tokensOutOf(usage))),
    },
  ];
}

/** One row a model a record names, or a row for a record that names none; a visit with no llm_call record is a row of nulls. */
export function modelCostRows(trail: StationRunRecord[]): CostRow[] {
  const calls = llmCallsOf(trail);

  if (calls.length === 0) return [NOTHING_COUNTED];

  return calls.flatMap((call) => (namesModels(call) ? Object.entries(call.models!).map(([model, counted]) => costRow(model, counted.cost_usd, counted)) : [costRow(null, call.costUsd, call.usage)]));
}

/** Claude Code says on its init line which credential it found: `none` is the subscription token, anything else a key. */
export function billingModeOf(trail: StationRunRecord[]): string {
  const init = trail
    .filter(({ kind }) => kind === "turn")
    .sort((first, second) => first.seq - second.seq)
    .map(({ body }) => body as { type?: string; subtype?: string; apiKeySource?: string })
    .find((body) => body.type === "system" && body.subtype === "init" && body.apiKeySource !== undefined);

  if (!init) return "unknown";

  return init.apiKeySource === "none" ? "subscription" : "api_key";
}

/** The models the visit's records counted tokens for and stated no price. */
export function unpricedOf(trail: StationRunRecord[]): string[] {
  return llmCallsOf(trail).flatMap(({ unpriced }) => (Array.isArray(unpriced) ? unpriced : []));
}

/** An agent visit that reported and whose row states no price. Mirrors MISSING_COST in costs.ts. */
export function isMissingCost(visit: StoredVisit, { costUsd }: CostRow): boolean {
  return visit.agentDefinitionHash !== null && visit.report !== null && costUsd === null;
}

/** The sums of the rows that fell under one key, rounded the way the SQL rounds. */
export function rollup(key: string | null, grouped: VisitCost[]): CostsRow {
  const visits = new Set(grouped.map(({ visit }) => visit.id));
  const missingCost = new Set(grouped.filter(({ visit, row }) => isMissingCost(visit, row)).map(({ visit }) => visit.id));
  const unpriced = new Set(grouped.flatMap((cost) => cost.unpriced));
  const cost = sumOf(presentOf(grouped.map(({ row }) => row.costUsd)));

  return {
    key,
    costUsd: Number(cost.toFixed(COST_DECIMALS)),
    tokensIn: sumOf(presentOf(grouped.map(({ row }) => row.tokensIn))),
    tokensOut: sumOf(presentOf(grouped.map(({ row }) => row.tokensOut))),
    visits: visits.size,
    visitsMissingCost: missingCost.size,
    unpriced: [...unpriced].sort(compareText),
  };
}

function llmCallsOf(trail: StationRunRecord[]): LlmCallBody[] {
  return trail.filter(({ kind }) => kind === "llm_call").map(({ body }) => body as LlmCallBody);
}

function costRow(model: string | null, costUsd: number | null | undefined, counts: TokenCounts | undefined): CostRow {
  return { model, costUsd: costUsd ?? null, tokensIn: tokensInOf(counts), tokensCacheRead: counts?.cache_read_input_tokens ?? 0, tokensOut: tokensOutOf(counts) };
}

function tokensInOf(counts: TokenCounts | undefined): number {
  return sumOf(presentOf([counts?.input_tokens, counts?.cache_creation_input_tokens, counts?.cache_read_input_tokens]));
}

function tokensOutOf(counts: TokenCounts | undefined): number {
  return counts?.output_tokens ?? 0;
}

function presentOf(values: (number | null | undefined)[]): number[] {
  return values.filter((value): value is number => value !== null && value !== undefined);
}

function sumOf(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
