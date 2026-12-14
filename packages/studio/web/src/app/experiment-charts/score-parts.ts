import type { Summary } from "@protocol";

export interface ScoreParts {
  arm: string;
  quality: number;
  cost: number;
  time: number;
}

const identity = (value: number) => value;
const negativeLog = (value: number) => -Math.log(Math.max(value, Number.MIN_VALUE));

type Arm = Summary["arms"][number];

/** The weighted quality, cost and time scores of each arm in rank order; they add up to the arm's score. Mirrors how the pipeline ranks. */
export function scorePartsOf(summary: Summary): ScoreParts[] {
  const { weights, arms } = summary;
  const total = weights.quality + weights.cost + weights.time;
  const share = (weight: number, scores: number[], index: number) => (total === 0 ? 0 : (weight * scores[index]) / total);
  const quality = scoresAmong(arms, (arm) => (arm.cells === 0 ? null : arm.quality), identity);
  const time = scoresAmong(arms, (arm) => (arm.cells === 0 ? null : arm.wall_ms.median), negativeLog);
  const cost = scoresAmong(arms, (arm) => (arm.cells === 0 ? null : (arm.cost_usd?.median ?? null)), negativeLog);

  return arms
    .map((arm, index) => ({ arm: arm.arm, rank: arm.rank, quality: share(weights.quality, quality, index), cost: share(weights.cost, cost, index), time: share(weights.time, time, index) }))
    .sort((first, second) => first.rank - second.rank);
}

function scoresAmong(arms: readonly Arm[], valueOf: (arm: Arm) => number | null, transform: (value: number) => number): number[] {
  const values = arms.flatMap((arm) => valueOf(arm) ?? []);
  const transformed = values.map(transform);
  const min = Math.min(...transformed);
  const max = Math.max(...transformed);
  const scores = transformed.map((value) => (max === min ? 1 : (value - min) / (max - min)));
  let next = 0;

  return arms.map((arm) => (valueOf(arm) === null ? 0 : scores[next++]));
}
