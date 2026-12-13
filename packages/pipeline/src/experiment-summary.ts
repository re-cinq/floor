import { z } from "zod";
import type { Experiment } from "./experiment.js";

const spreadSchema = z.strictObject({ p25: z.number(), median: z.number(), p75: z.number() });

export const armSummarySchema = z.strictObject({
  arm: z.string(),
  cells: z.number(),
  errors: z.number(),
  working: z.number(),
  success_rate: z.number(),
  judge_mean: z.number().nullable(),
  quality: z.number(),
  cost_usd: spreadSchema.nullable(),
  wall_ms: spreadSchema,
  cost_per_working_usd: z.number().nullable(),
  few: z.boolean(),
  score: z.number(),
  rank: z.number(),
});

export const summarySchema = z.strictObject({
  version: z.string(),
  weights: z.strictObject({ quality: z.number(), cost: z.number(), time: z.number() }),
  arms: z.array(armSummarySchema),
  judge_cost_usd: z.number(),
});

/** The parts of a cell result the summary reads; Studio's `CellResult` satisfies it. */
export const summaryCellSchema = z.looseObject({
  task: z.string(),
  arm: z.string(),
  state: z.enum(["done", "error"]),
  fingerprint: z.looseObject({ station_version: z.string() }),
  cost_usd: z.number().optional(),
  wall_ms: z.number(),
  outcome_matches: z.boolean().optional(),
  acceptance: z.looseObject({ passed: z.boolean() }).optional(),
  checks: z.looseObject({ setup: z.looseObject({ passed: z.boolean() }).optional(), checks: z.array(z.looseObject({ passed: z.boolean() })) }).optional(),
  judge: z.looseObject({ cost_usd: z.number().optional(), correctness: z.number().optional(), completeness: z.number().optional(), closeness: z.number().optional() }).optional(),
});

export type ArmSummary = z.infer<typeof armSummarySchema>;
export type Summary = z.infer<typeof summarySchema>;
export type SummaryCell = z.infer<typeof summaryCellSchema>;
type Spread = z.infer<typeof spreadSchema>;
type Measured = Omit<ArmSummary, "score" | "rank">;
interface Shares {
  success: number;
  judge: number;
}

const DEFAULT_WEIGHTS = { quality: 6, cost: 2, time: 2 };
const DEFAULT_SHARES = { success: 0.7, judge: 0.3 };
const GRADE_SPAN = 4;
const LOWER_QUARTILE = 0.25;
const MIDDLE = 0.5;
const UPPER_QUARTILE = 0.75;
const PRECISION = 12;

export function summaryOf(experiment: Experiment, cells: readonly SummaryCell[]): Summary {
  const { weights, quality: shares } = rankingOf(experiment);
  const names = [...new Set(cells.map((cell) => cell.arm))];
  const measured = names.map((name) => measure(name, cells.filter((cell) => cell.arm === name), shares));

  return {
    version: versionOf(cells),
    weights: { ...weights },
    arms: rankOf(scoreOf(measured, weights)),
    judge_cost_usd: cells.reduce((sum, cell) => sum + judgeCostOf(cell), 0),
  };
}

function rankingOf(experiment: Experiment): { weights: Summary["weights"]; quality: Shares } {
  return { weights: experiment.ranking?.weights ?? DEFAULT_WEIGHTS, quality: experiment.ranking?.quality ?? DEFAULT_SHARES };
}

function versionOf(cells: readonly SummaryCell[]): string {
  const { fingerprint } = cells.at(0) ?? {};

  return fingerprint?.station_version ?? "";
}

function judgeCostOf(cell: SummaryCell): number {
  return cell.state === "done" ? (cell.judge?.cost_usd ?? 0) : 0;
}

function measure(arm: string, all: SummaryCell[], shares: Shares): Measured {
  const done = all.filter((cell) => cell.state === "done");
  const working = done.filter(isWorking).length;
  const costs = done.flatMap((cell) => (cell.cost_usd === undefined ? [] : [cell.cost_usd]));
  const successRate = successRateOf(done);
  const judgeMean = judgeMeanOf(done);

  return {
    arm,
    cells: done.length,
    errors: all.length - done.length,
    working,
    success_rate: successRate,
    judge_mean: judgeMean,
    quality: qualityOf(successRate, judgeMean, shares),
    cost_usd: costs.length === 0 ? null : spreadOf(costs),
    wall_ms: spreadOf(done.map((cell) => cell.wall_ms)),
    cost_per_working_usd: costPerWorkingOf(costs, done.length, working),
    few: done.length < 2,
  };
}

function isWorking(cell: SummaryCell): boolean {
  return cell.acceptance?.passed !== false && !checksFailed(cell) && cell.outcome_matches !== false;
}

function checksFailed(cell: SummaryCell): boolean {
  const { checks } = cell;

  return checks !== undefined && (checks.setup?.passed === false || checks.checks.some((check) => !check.passed));
}

function successRateOf(done: SummaryCell[]): number {
  const byTask = new Map<string, SummaryCell[]>();

  for (const cell of done) {
    byTask.set(cell.task, [...(byTask.get(cell.task) ?? []), cell]);
  }

  return mean([...byTask.values()].map((cells) => cells.filter(isWorking).length / cells.length));
}

function judgeMeanOf(done: SummaryCell[]): number | null {
  const grades = done.flatMap(gradesOf);

  return grades.length === 0 ? null : mean(grades);
}

function gradesOf(cell: SummaryCell): number[] {
  const { correctness, completeness, closeness } = cell.judge ?? {};

  return [correctness, completeness, closeness].filter((grade) => grade !== undefined);
}

function qualityOf(successRate: number, judgeMean: number | null, shares: Shares): number {
  if (judgeMean === null) return successRate;

  return shares.success * successRate + (shares.judge * (judgeMean - 1)) / GRADE_SPAN;
}

function costPerWorkingOf(costs: number[], cells: number, working: number): number | null {
  return costs.length === 0 || working === 0 ? null : (mean(costs) * cells) / working;
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function spreadOf(values: number[]): Spread {
  const sorted = values.toSorted((left, right) => left - right);

  return { p25: percentile(sorted, LOWER_QUARTILE), median: percentile(sorted, MIDDLE), p75: percentile(sorted, UPPER_QUARTILE) };
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = (sorted.length - 1) * fraction;
  const low = sorted[Math.floor(index)];
  const high = sorted[Math.ceil(index)];

  return Number((low + (high - low) * (index - Math.floor(index))).toPrecision(PRECISION));
}

function scoreOf(arms: Measured[], weights: Summary["weights"]): Omit<ArmSummary, "rank">[] {
  const total = weights.quality + weights.cost + weights.time;
  const quality = linearScores(arms.map((arm) => arm.quality));
  const time = logScores(arms.map((arm) => arm.wall_ms.median));
  const cost = costScoresOf(arms);

  return arms.map((arm, index) => ({ ...arm, score: (weights.quality * quality[index] + weights.cost * cost[index] + weights.time * time[index]) / total }));
}

function costScoresOf(arms: Measured[]): number[] {
  const medians = arms.flatMap((arm) => (arm.cost_usd === null ? [] : [arm.cost_usd.median]));
  const scores = logScores(medians);
  let next = 0;

  return arms.map((arm) => (arm.cost_usd === null ? 0 : scores[next++]));
}

function logScores(values: number[]): number[] {
  return linearScores(values.map((value) => -Math.log(Math.max(value, Number.MIN_VALUE))));
}

function linearScores(values: number[]): number[] {
  const min = Math.min(...values);
  const max = Math.max(...values);

  return values.map((value) => (max === min ? 1 : (value - min) / (max - min)));
}

function rankOf(arms: Omit<ArmSummary, "rank">[]): ArmSummary[] {
  const eligible = (arm: Omit<ArmSummary, "rank">): number => Number(arm.working > 0 && !arm.few);
  const order = arms.map((arm, index) => ({ arm, index })).toSorted((left, right) => eligible(right.arm) - eligible(left.arm) || right.arm.score - left.arm.score || left.index - right.index);

  return order.map(({ arm }, position) => ({ ...arm, rank: position + 1 }));
}
