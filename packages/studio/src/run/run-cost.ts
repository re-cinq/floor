// Reads what an agent run cost and how long it took from the end of its transcript.
import { runEndOf } from "./run-end.js";
import type { RunLine } from "../protocol.js";

export interface RunCost {
  costUsd?: number;
  durationMs?: number;
}

export function runCost(lines: RunLine[]): RunCost {
  const stated = runEndOf(lines);
  const costUsd = statedAmount(stated?.costUsd);
  const durationMs = statedAmount(stated?.durationMs);
  const cost: RunCost = {};

  if (costUsd !== undefined) cost.costUsd = costUsd;
  if (durationMs !== undefined) cost.durationMs = durationMs;

  return cost;
}

function statedAmount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}
