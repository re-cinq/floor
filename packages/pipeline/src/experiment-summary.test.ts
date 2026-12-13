import { describe, expect, it } from "vitest";
import { experimentSchema } from "./experiment.js";
import { summaryOf, type SummaryCell } from "./experiment-summary.js";

const SHA = "a".repeat(40);
const EXPERIMENT = experimentSchema.parse({
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample", checks: [] },
  tasks: [{ id: "t-1", start_sha: SHA, needs: { ticket: { file: "tasks/t-1.md" } } }],
  arms: [{ model: "arm-a" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 10,
});

function cellOf(scores: Partial<SummaryCell> = {}): SummaryCell {
  return { task: "t-1", arm: "arm-a", state: "done", fingerprint: { station_version: "v1" }, cost_usd: 1, wall_ms: 1000, ...scores };
}

describe("summaryOf refuses to count what a score said no to or could not say", () => {
  it("counts a cell whose checks setup failed as not working, though it ran no check", () => {
    const [arm] = summaryOf(EXPERIMENT, [cellOf({ checks: { setup: { passed: false }, checks: [] } }), cellOf()]).arms;

    expect({ working: arm.working, success_rate: arm.success_rate }).toEqual({ working: 1, success_rate: 0.5 });
  });

  it("reads a judge that answered an error instead of grades as no grade: the cell still works, judge_mean is null, and its cost is the judge's, not the arm's", () => {
    const judgeError = { model: "claude-opus-5-5", error: "the judge timed out", cost_usd: 0.4 } as SummaryCell["judge"];
    const summary = summaryOf(EXPERIMENT, [cellOf({ judge: judgeError }), cellOf()]);
    const [arm] = summary.arms;

    expect({ working: arm.working, judge_mean: arm.judge_mean, quality: arm.quality, cost: arm.cost_usd?.median, judgeCost: summary.judge_cost_usd }).toEqual({
      working: 2,
      judge_mean: null,
      quality: 1,
      cost: 1,
      judgeCost: 0.4,
    });
  });
});
