import { experimentResultsSchema, type CellResult, type CollectionView, type ExperimentResults } from "@protocol";
import { StudioConnection } from "@/socket/studio-connection";

export const EMPTY_COLLECTION: CollectionView = {
  lines: [],
  agents: [],
  refused: [],
  counts: { lines: 0, agents: 0, refused: 0, problems: 0 },
};

const SHA_LENGTH = 40;
const START_SHA = "a".repeat(SHA_LENGTH);
const GPT_SUCCESS_NUMERATOR = 2;
const TASK_COUNT = 3;
const OPUS_SUCCESS_NUMERATOR = 5;
const OPUS_SUCCESS_DENOMINATOR = 9;
const MULTI_ARM_JUDGE_COST_USD = 0.7;

export function multiArmScenario() {
  const tasks = [{ id: "t-1" }, { id: "t-2" }, { id: "t-3" }];
  const experiment = { station: "work", arms: [{ model: "claude-opus-5-5" }, { model: "claude-sonnet-5-5" }, { model: "claude-haiku-5-5" }, { model: "gpt-6" }], tasks };
  const cells: CellResult[] = [
    ...tasks.map((task) => doneCellOf({ task: task.id, arm: "claude-haiku-5-5", replicate: 1, costUsd: 0.01, wallMs: 60000, grade: 5 })),
    ...tasks.map((task) => doneCellOf({ task: task.id, arm: "claude-sonnet-5-5", replicate: 1, costUsd: 1.0, wallMs: 120000, grade: 5 })),
    doneCellOf({ task: "t-1", arm: "gpt-6", replicate: 1, costUsd: 0.1, wallMs: 180000, grade: 4 }),
    doneCellOf({ task: "t-2", arm: "gpt-6", replicate: 1, costUsd: 0.1, wallMs: 180000, grade: 4 }),
    doneCellOf({ task: "t-3", arm: "gpt-6", replicate: 1, costUsd: 0.1, wallMs: 180000, working: false, grade: 4 }),
    doneCellOf({ task: "t-1", arm: "claude-opus-5-5", replicate: 1, wallMs: 240000, grade: 1 }),
    doneCellOf({ task: "t-1", arm: "claude-opus-5-5", replicate: 2, wallMs: 300000, grade: 1 }),
    doneCellOf({ task: "t-1", arm: "claude-opus-5-5", replicate: 3, wallMs: 360000, working: false, grade: 1 }),
    doneCellOf({ task: "t-2", arm: "claude-opus-5-5", replicate: 1, wallMs: 600000, grade: 1 }),
    errorCellOf({ task: "t-2", arm: "claude-opus-5-5", replicate: 2, wallMs: 990000, costUsd: 7.77 }),
    doneCellOf({ task: "t-3", arm: "claude-opus-5-5", replicate: 1, wallMs: 600000, working: false, grade: 1 }),
  ];
  const arms = [
    armSummaryOf({ arm: "claude-haiku-5-5", cells: 3, errors: 0, working: 3, judgeMean: 5, quality: 1, costUsd: 0.01, wallMs: 60000, costPerWorking: 0.01, few: false, score: 1, rank: 1 }),
    armSummaryOf({ arm: "claude-sonnet-5-5", cells: 3, errors: 0, working: 3, judgeMean: 5, quality: 1, costUsd: 1, wallMs: 120000, costPerWorking: 1, few: false, score: 0.722629438553, rank: 2 }),
    armSummaryOf({ arm: "gpt-6", cells: 3, errors: 0, working: 2, successRate: GPT_SUCCESS_NUMERATOR / TASK_COUNT, judgeMean: 4, quality: 0.691666666667, costUsd: 0.1, wallMs: 180000, costPerWorking: 0.15, few: false, score: 0.47464328872, rank: 3 }),
    { ...armSummaryOf({ arm: "claude-opus-5-5", cells: 5, errors: 1, working: 3, successRate: OPUS_SUCCESS_NUMERATOR / OPUS_SUCCESS_DENOMINATOR, judgeMean: 1, quality: 0.388888888889, costUsd: null, wallMs: 360000, costPerWorking: null, few: false, score: 0, rank: 4 }), wall_ms: { p25: 300000, median: 360000, p75: 600000 } },
  ];

  return { experiment, results: resultsOf([{ version: "v1", cells: cells.length, latest_at: "2026-12-12T00:00:00.000Z" }], cells, arms, MULTI_ARM_JUDGE_COST_USD) };
}

export function studioOf(results: ExperimentResults, experiment: Record<string, unknown>): StudioConnection {
  const parsed = experimentResultsSchema.parse(results);

  return Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), {
    experimentResults: () => Promise.resolve(parsed),
    readExperiment: () => Promise.resolve({ experiment }),
  });
}

export function resultsOf(versions: ExperimentResults["versions"], cells: CellResult[], arms: ExperimentResults["summary"]["arms"], judgeCost = 0): ExperimentResults {
  return { current: "v1", shown: "v1", versions, cells, judge_cost_usd: judgeCost, summary: { version: "v1", weights: { quality: 6, cost: 2, time: 2 }, arms, judge_cost_usd: judgeCost } };
}

export interface ArmSeed {
  arm: string;
  cells: number;
  errors: number;
  working: number;
  successRate?: number;
  judgeMean?: number | null;
  quality: number;
  costUsd: number | null;
  wallMs: number;
  costPerWorking: number | null;
  few: boolean;
  score: number;
  rank: number;
}

export function armSummaryOf(seed: ArmSeed) {
  return {
    arm: seed.arm,
    cells: seed.cells,
    errors: seed.errors,
    working: seed.working,
    success_rate: seed.successRate ?? (seed.cells > 0 ? seed.working / seed.cells : 0),
    judge_mean: seed.judgeMean ?? null,
    quality: seed.quality,
    cost_usd: seed.costUsd === null ? null : { p25: seed.costUsd, median: seed.costUsd, p75: seed.costUsd },
    wall_ms: { p25: seed.wallMs, median: seed.wallMs, p75: seed.wallMs },
    cost_per_working_usd: seed.costPerWorking,
    few: seed.few,
    score: seed.score,
    rank: seed.rank,
  };
}

export function doneCellOf(seed: { task: string; arm: string; replicate: number; wallMs: number; costUsd?: number; working?: boolean; grade?: number }): CellResult {
  return {
    task: seed.task,
    arm: seed.arm,
    replicate: seed.replicate,
    permission: "acceptEdits",
    state: "done",
    outcome: "success",
    outcome_matches: seed.working ?? true,
    fingerprint: { station_version: "v1", prompt_sha256: "p", model: seed.arm, cli_version: "2.1.0", start_sha: START_SHA },
    produced: [],
    exit_code: 0,
    ...(seed.costUsd === undefined ? {} : { cost_usd: seed.costUsd }),
    wall_ms: seed.wallMs,
    started_at: "2026-12-12T00:00:00.000Z",
    ...(seed.grade === undefined ? {} : { judge: { model: "claude-opus-5-5", correctness: seed.grade, completeness: seed.grade, closeness: seed.grade, rationale: "Reviewed.", cost_usd: 0.05 } }),
  };
}

export function errorCellOf(seed: { task: string; arm: string; replicate: number; wallMs: number; costUsd?: number }): CellResult {
  return {
    task: seed.task,
    arm: seed.arm,
    replicate: seed.replicate,
    permission: "acceptEdits",
    state: "error",
    reason: "rate limit",
    fingerprint: { station_version: "v1", prompt_sha256: "p", model: seed.arm, cli_version: "2.1.0", start_sha: START_SHA },
    produced: [],
    exit_code: 1,
    ...(seed.costUsd === undefined ? {} : { cost_usd: seed.costUsd }),
    wall_ms: seed.wallMs,
    started_at: "2026-12-12T00:00:00.000Z",
  };
}
