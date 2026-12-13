import { describe, expect, it } from "vitest";
import { experimentSchema } from "./experiment.js";
import { summaryOf, type SummaryCell } from "./experiment-summary.js";

const EXPERIMENT = experimentSchema.parse({
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample", checks: [] },
  tasks: [{ id: "t-1", start_sha: "a".repeat(40), needs: {} }],
  arms: [{ model: "arm-fast" }, { model: "arm-slow" }, { model: "arm-broken" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 50,
});

function cellOf(arm: string, state: "done" | "error", wallMs: number): SummaryCell {
  return { task: "t-1", arm, state, fingerprint: { station_version: "v1" }, cost_usd: wallMs / 1000, wall_ms: wallMs };
}

describe("summaryOf leaves out what is not a result", () => {
  it("gives the other arms the same scores whether or not an arm whose cells all ended in error is there", () => {
    const working = [cellOf("arm-fast", "done", 100), cellOf("arm-fast", "done", 100), cellOf("arm-slow", "done", 400), cellOf("arm-slow", "done", 400)];

    const scoresOf = (cells: SummaryCell[]) => {
      const { arms } = summaryOf(EXPERIMENT, cells);

      return Object.fromEntries(arms.filter(({ cells: done }) => done > 0).map(({ arm, score }) => [arm, score]));
    };

    expect(scoresOf([...working, cellOf("arm-broken", "error", 0), cellOf("arm-broken", "error", 0)])).toEqual(scoresOf(working));
  });
});

describe("summaryOf scores no arm outside 0-1", () => {
  it("never gives a score outside 0-1 for an experiment file with a negative ranking weight", () => {
    const negative = experimentSchema.parse({ ...EXPERIMENT, ranking: { weights: { quality: 6, cost: -10, time: 2 } } });
    const cells = [cellOf("arm-fast", "done", 100), cellOf("arm-fast", "done", 100), cellOf("arm-slow", "done", 400), cellOf("arm-slow", "done", 400)];
    const scores = (() => {
      try {
        return summaryOf(negative, cells).arms.map(({ score }) => score);
      } catch {
        return "refused";
      }
    })();

    expect(scores === "refused" || scores.every((score) => score >= 0 && score <= 1)).toBe(true);
  });
});
