import { describe, expect, it } from "vitest";
import { experimentSchema, validateExperiment, type CollectionShape, type Experiment } from "./experiment.js";
import { summaryOf } from "./experiment-summary.js";

const SHA = "a".repeat(40);
const COLLECTION: CollectionShape = {
  "review-loop": {
    draft: { kind: "agent", outcomes: ["success", "failed"], needs: [{ name: "ticket" }] },
  },
};

const BASE_EXPERIMENT = {
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample", checks: [] },
  tasks: ["t-1", "t-2", "t-3"].map((id) => ({ id, start_sha: SHA, needs: { ticket: { file: `tasks/${id}.md` } } })),
  arms: [{ model: "arm-quality" }, { model: "arm-fast" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 50,
};

function experimentOf(overrides: Partial<Experiment> = {}): Experiment {
  return experimentSchema.parse({ ...BASE_EXPERIMENT, ...overrides });
}

interface DoneCellSeed {
  task: string;
  arm: string;
  replicate: number;
  costUsd?: number;
  wallMs?: number;
  failedAcceptance?: boolean;
  failedCheck?: boolean;
  outcomeMatches?: boolean;
  scoreError?: string;
  judgeGrade?: number;
  judgeCostUsd?: number;
}

function doneCell(seed: DoneCellSeed) {
  return {
    task: seed.task,
    arm: seed.arm,
    replicate: seed.replicate,
    permission: "acceptEdits" as const,
    state: "done" as const,
    outcome: "success",
    fingerprint: { station_version: "v1", prompt_sha256: "p", model: seed.arm, cli_version: "2.1.0", start_sha: SHA },
    produced: [],
    exit_code: 0,
    wall_ms: seed.wallMs ?? 1000,
    started_at: "2026-12-12T00:00:00.000Z",
    ...optionalScoresOf(seed),
  };
}

function optionalScoresOf(seed: DoneCellSeed) {
  return {
    ...(seed.costUsd === undefined ? {} : { cost_usd: seed.costUsd }),
    ...verdictScoresOf(seed),
    ...(seed.scoreError === undefined ? {} : { score_error: seed.scoreError }),
    ...(seed.judgeGrade === undefined ? {} : { judge: judgeGrades(seed.judgeGrade, seed.judgeCostUsd) }),
  };
}

function verdictScoresOf(seed: DoneCellSeed) {
  return {
    ...(seed.failedAcceptance ? { acceptance: { red_on_base: true, green_after: false, passed: false, tail: "", timed_out: false } } : {}),
    ...(seed.failedCheck ? { checks: { checks: [{ name: "unit", passed: false, timed_out: false, exit_code: 1, tail: "", wall_ms: 100 }] } } : {}),
    ...(seed.outcomeMatches === undefined ? {} : { outcome_matches: seed.outcomeMatches }),
  };
}

function judgeGrades(grade: number, costUsd = 0.05) {
  return { model: "claude-opus-5-5", correctness: grade, completeness: grade, closeness: grade, rationale: "Reviewed.", cost_usd: costUsd };
}

function errorCell(seed: { task: string; arm: string; replicate: number; costUsd: number; wallMs: number }) {
  return {
    task: seed.task,
    arm: seed.arm,
    replicate: seed.replicate,
    permission: "acceptEdits" as const,
    state: "error" as const,
    reason: "rate limit",
    fingerprint: { station_version: "v1", prompt_sha256: "p", model: seed.arm, cli_version: "2.1.0", start_sha: SHA },
    produced: [],
    exit_code: 1,
    cost_usd: seed.costUsd,
    wall_ms: seed.wallMs,
    started_at: "2026-12-12T00:00:00.000Z",
  };
}

describe("summaryOf and ranking acceptance", () => {
  it("computes success rates, judge means, spreads, cost per working result, scores, and ranks for two arms across three tasks", () => {
    const qualityCosts = [0.1, 0.2, 0.2, 0.4, 0.4, 0.8];
    const qualityTimes = [1000, 2000, 2000, 4000, 4000, 8000];
    const fastCosts = [0.05, 0.1, 0.1, 0.2, 0.2, 0.4];
    const fastTimes = [500, 1000, 1000, 2000, 2000, 4000];
    const fastWorking = [true, true, true, false, false, false];
    const pairs = [
      { task: "t-1", replicate: 1 },
      { task: "t-1", replicate: 2 },
      { task: "t-2", replicate: 1 },
      { task: "t-2", replicate: 2 },
      { task: "t-3", replicate: 1 },
      { task: "t-3", replicate: 2 },
    ];
    const cells = [
      ...pairs.map((pair, index) => doneCell({ ...pair, arm: "arm-quality", costUsd: qualityCosts[index], wallMs: qualityTimes[index], outcomeMatches: true, judgeGrade: 5 })),
      ...pairs.map((pair, index) => doneCell({ ...pair, arm: "arm-fast", costUsd: fastCosts[index], wallMs: fastTimes[index], outcomeMatches: fastWorking[index], judgeGrade: 3 })),
    ];

    const summary = summaryOf(experimentOf(), cells);
    const qualityArm = summary.arms.find((arm) => arm.arm === "arm-quality");
    const fastArm = summary.arms.find((arm) => arm.arm === "arm-fast");

    expect({
      version: summary.version,
      weights: summary.weights,
      judgeCost: summary.judge_cost_usd,
      order: summary.arms.map((arm) => arm.arm),
      qualityArm,
      fastArm,
    }).toEqual({
      version: "v1",
      weights: { quality: 6, cost: 2, time: 2 },
      judgeCost: expect.closeTo(0.6, 5),
      order: ["arm-quality", "arm-fast"],
      qualityArm: {
        arm: "arm-quality",
        cells: 6,
        errors: 0,
        working: 6,
        success_rate: 1,
        judge_mean: 5,
        quality: 1,
        cost_usd: { p25: 0.2, median: 0.3, p75: 0.4 },
        wall_ms: { p25: 2000, median: 3000, p75: 4000 },
        cost_per_working_usd: expect.closeTo(0.35, 5),
        few: false,
        score: expect.closeTo(0.6, 5),
        rank: 1,
      },
      fastArm: {
        arm: "arm-fast",
        cells: 6,
        errors: 0,
        working: 3,
        success_rate: 0.5,
        judge_mean: 3,
        quality: 0.5,
        cost_usd: { p25: 0.1, median: 0.15, p75: 0.2 },
        wall_ms: { p25: 1000, median: 1500, p75: 2000 },
        cost_per_working_usd: expect.closeTo(0.35, 5),
        few: false,
        score: expect.closeTo(0.4, 5),
        rank: 2,
      },
    });
  });

  it("weights tasks equally in success_rate, evaluates working-cell score rules, and falls back to success_rate without judge", () => {
    const experiment = experimentOf({
      arms: [{ model: "arm-equal-tasks" }, { model: "arm-scores" }],
      tasks: [
        { id: "t-big", start_sha: SHA, needs: { ticket: { file: "tasks/t-big.md" } } },
        { id: "t-small", start_sha: SHA, needs: { ticket: { file: "tasks/t-small.md" } } },
      ],
    });
    const cells = [
      doneCell({ task: "t-big", arm: "arm-equal-tasks", replicate: 1, outcomeMatches: true }),
      doneCell({ task: "t-big", arm: "arm-equal-tasks", replicate: 2, outcomeMatches: true }),
      doneCell({ task: "t-big", arm: "arm-equal-tasks", replicate: 3, outcomeMatches: true }),
      doneCell({ task: "t-big", arm: "arm-equal-tasks", replicate: 4, outcomeMatches: true }),
      doneCell({ task: "t-small", arm: "arm-equal-tasks", replicate: 1, outcomeMatches: false }),
      doneCell({ task: "t-big", arm: "arm-scores", replicate: 1, failedAcceptance: true }),
      doneCell({ task: "t-big", arm: "arm-scores", replicate: 2, failedCheck: true }),
      doneCell({ task: "t-big", arm: "arm-scores", replicate: 3, outcomeMatches: false }),
      doneCell({ task: "t-small", arm: "arm-scores", replicate: 1, scoreError: "not a git repository" }),
    ];

    const summary = summaryOf(experiment, cells);
    const equalTasks = summary.arms.find((arm) => arm.arm === "arm-equal-tasks");
    const scoresArm = summary.arms.find((arm) => arm.arm === "arm-scores");

    expect({
      equalSuccessRate: equalTasks?.success_rate,
      equalJudgeMean: equalTasks?.judge_mean,
      equalQuality: equalTasks?.quality,
      scoresWorking: scoresArm?.working,
      scoresSuccessRate: scoresArm?.success_rate,
    }).toEqual({
      equalSuccessRate: 0.5,
      equalJudgeMean: null,
      equalQuality: 0.5,
      scoresWorking: 1,
      scoresSuccessRate: 0.5,
    });
  });

  it("excludes unpriced arms from priced cost bounds, ranks few and zero-working arms after working full arms, and ignores error cells", () => {
    const pricingCells = [
      doneCell({ task: "t-1", arm: "arm-cheap", replicate: 1, costUsd: 0.01, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-cheap", replicate: 2, costUsd: 0.01, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-mid", replicate: 1, costUsd: 0.1, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-mid", replicate: 2, costUsd: 0.1, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-dear", replicate: 1, costUsd: 1.0, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-dear", replicate: 2, costUsd: 1.0, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-free", replicate: 1, wallMs: 1000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-free", replicate: 2, wallMs: 1000, outcomeMatches: true }),
    ];
    const pricing = summaryOf(experimentOf({ arms: [{ model: "arm-cheap" }, { model: "arm-mid" }, { model: "arm-dear" }, { model: "arm-free" }] }), pricingCells);

    const fewCells = [
      doneCell({ task: "t-1", arm: "arm-one", replicate: 1, costUsd: 0.01, wallMs: 500, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-two", replicate: 1, costUsd: 1.0, wallMs: 2000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-two", replicate: 2, costUsd: 1.0, wallMs: 2000, outcomeMatches: false }),
      errorCell({ task: "t-1", arm: "arm-two", replicate: 3, costUsd: 0.01, wallMs: 100 }),
      doneCell({ task: "t-1", arm: "arm-zero", replicate: 1, costUsd: 0.01, wallMs: 500, outcomeMatches: false }),
      doneCell({ task: "t-1", arm: "arm-zero", replicate: 2, costUsd: 0.01, wallMs: 500, outcomeMatches: false }),
    ];
    const fewSummary = summaryOf(experimentOf({ arms: [{ model: "arm-one" }, { model: "arm-two" }, { model: "arm-zero" }] }), fewCells);

    expect({
      pricedScores: pricing.arms.map((arm) => ({ arm: arm.arm, cost: arm.cost_usd, costPerWorking: arm.cost_per_working_usd, score: arm.score })),
      fewOrder: fewSummary.arms.map((arm) => ({ arm: arm.arm, rank: arm.rank, few: arm.few, cells: arm.cells, errors: arm.errors, working: arm.working, costPerWorking: arm.cost_per_working_usd })),
    }).toEqual({
      pricedScores: [
        { arm: "arm-cheap", cost: { p25: 0.01, median: 0.01, p75: 0.01 }, costPerWorking: 0.01, score: expect.closeTo(1, 5) },
        { arm: "arm-mid", cost: { p25: 0.1, median: 0.1, p75: 0.1 }, costPerWorking: 0.1, score: expect.closeTo(0.9, 5) },
        { arm: "arm-dear", cost: { p25: 1, median: 1, p75: 1 }, costPerWorking: 1, score: expect.closeTo(0.8, 5) },
        { arm: "arm-free", cost: null, costPerWorking: null, score: expect.closeTo(0.8, 5) },
      ],
      fewOrder: [
        { arm: "arm-two", rank: 1, few: false, cells: 2, errors: 1, working: 1, costPerWorking: 2 },
        { arm: "arm-one", rank: 2, few: true, cells: 1, errors: 0, working: 1, costPerWorking: 0.01 },
        { arm: "arm-zero", rank: 3, few: false, cells: 2, errors: 0, working: 0, costPerWorking: null },
      ],
    });
  });

  it("ranks by quality alone with weights { quality: 1, cost: 0, time: 0 } and validates ranking weights and quality shares", () => {
    const qualityOnly = experimentOf({ ranking: { weights: { quality: 1, cost: 0, time: 0 } } });
    const cells = [
      doneCell({ task: "t-1", arm: "arm-quality", replicate: 1, costUsd: 5, wallMs: 9000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-quality", replicate: 2, costUsd: 5, wallMs: 9000, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-fast", replicate: 1, costUsd: 0.01, wallMs: 100, outcomeMatches: true }),
      doneCell({ task: "t-1", arm: "arm-fast", replicate: 2, costUsd: 0.01, wallMs: 100, outcomeMatches: false }),
    ];
    const summary = summaryOf(qualityOnly, cells);
    const negativeWeight = validateExperiment(experimentOf({ ranking: { weights: { cost: -1 } } }), COLLECTION);
    const zeroWeights = validateExperiment(experimentOf({ ranking: { weights: { quality: 0, cost: 0, time: 0 } } }), COLLECTION);
    const negativeShare = validateExperiment(experimentOf({ ranking: { quality: { success: -0.1, judge: 1 } } }), COLLECTION);
    const zeroShares = validateExperiment(experimentOf({ ranking: { quality: { success: 0, judge: 0 } } }), COLLECTION);
    const strictParse = experimentSchema.safeParse({ ...experimentOf(), ranking: { extra: 1 } });

    expect({
      weights: summary.weights,
      order: summary.arms.map((arm) => ({ arm: arm.arm, score: arm.score, rank: arm.rank })),
      negativeWeight,
      zeroWeights,
      negativeShareCount: negativeShare.length,
      zeroSharesCount: zeroShares.length,
      strictRejected: strictParse.success,
    }).toEqual({
      weights: { quality: 1, cost: 0, time: 0 },
      order: [
        { arm: "arm-quality", score: 1, rank: 1 },
        { arm: "arm-fast", score: 0, rank: 2 },
      ],
      negativeWeight: ["ranking weights must not be negative"],
      zeroWeights: ["ranking weights must not all be 0"],
      negativeShareCount: 1,
      zeroSharesCount: 1,
      strictRejected: false,
    });
  });
});

describe("summaryOf weighs quality by the file's shares", () => {
  it("gives quality 0.75 for a success rate of 0.5 and a judge mean of 5 under shares success 0.5, judge 0.5, and 1 when a negative success share counts as 0", () => {
    const cells = [
      doneCell({ task: "t-1", arm: "arm-quality", replicate: 1, outcomeMatches: true, judgeGrade: 5 }),
      doneCell({ task: "t-1", arm: "arm-quality", replicate: 2, outcomeMatches: false, judgeGrade: 5 }),
    ];

    const qualityUnder = (quality: { success: number; judge: number }) => {
      const [arm] = summaryOf(experimentOf({ ranking: { quality } }), cells).arms;

      return arm.quality;
    };

    expect({ even: qualityUnder({ success: 0.5, judge: 0.5 }), negative: qualityUnder({ success: -1, judge: 1 }) }).toEqual({ even: 0.75, negative: 1 });
  });
});

describe("summaryOf refuses to count what a score said no to or could not say", () => {
  it("counts a cell whose checks setup failed as not working, though it ran no check", () => {
    const setupFailed = { ...doneCell({ task: "t-1", arm: "arm-quality", replicate: 1 }), checks: { setup: { passed: false, tail: "", wall_ms: 10 }, checks: [] } };
    const [arm] = summaryOf(experimentOf(), [setupFailed, doneCell({ task: "t-1", arm: "arm-quality", replicate: 2 })]).arms;

    expect({ working: arm.working, successRate: arm.success_rate }).toEqual({ working: 1, successRate: 0.5 });
  });

  it("reads a judge that answered an error instead of grades as no grade: the cell still works, judge_mean is null, and its cost is the judge's, not the arm's", () => {
    const judged = { ...doneCell({ task: "t-1", arm: "arm-quality", replicate: 1, costUsd: 1 }), judge: { model: "claude-opus-5-5", error: "the judge timed out", cost_usd: 0.4 } };
    const summary = summaryOf(experimentOf(), [judged, doneCell({ task: "t-1", arm: "arm-quality", replicate: 2, costUsd: 1 })]);
    const [arm] = summary.arms;

    expect({ working: arm.working, judgeMean: arm.judge_mean, quality: arm.quality, cost: arm.cost_usd?.median, judgeCost: summary.judge_cost_usd }).toEqual({
      working: 2,
      judgeMean: null,
      quality: 1,
      cost: 1,
      judgeCost: 0.4,
    });
  });
});
