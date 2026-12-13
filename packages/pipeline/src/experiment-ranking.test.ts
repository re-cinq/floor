import { describe, expect, it } from "vitest";
import { experimentSchema, rankingOf, validateExperiment } from "./experiment.js";

const SHA = "a".repeat(40);
const collection = { "review-loop": { draft: { kind: "agent" as const, outcomes: [], needs: [{ name: "ticket" }] } } };
const FILE = {
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample" },
  tasks: [{ id: "t-1", start_sha: SHA, needs: { ticket: { file: "t.md" } } }],
  arms: [{ model: "claude-sonnet-5-5" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 10,
};
const withRanking = (ranking: unknown) => experimentSchema.parse({ ...FILE, ranking });

describe("experimentSchema ranking", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#experiment-file
  it("fills the ranking defaults whether ranking is left out or empty, refuses unknown keys, and names negative or all-zero weights and quality shares", () => {
    expect({
      omitted: rankingOf(experimentSchema.parse(FILE)),
      defaults: withRanking({}).ranking,
      partial: withRanking({ weights: { cost: 5 } }).ranking,
      unknown: experimentSchema.safeParse({ ...FILE, ranking: { extra: 1 } }).success,
      negativeWeight: validateExperiment(withRanking({ weights: { cost: -1 } }), collection),
      zeroWeights: validateExperiment(withRanking({ weights: { quality: 0, cost: 0, time: 0 } }), collection),
      negativeShare: validateExperiment(withRanking({ quality: { judge: -1 } }), collection),
      zeroShares: validateExperiment(withRanking({ quality: { success: 0, judge: 0 } }), collection),
    }).toEqual({
      omitted: { weights: { quality: 6, cost: 2, time: 2 }, quality: { success: 0.7, judge: 0.3 } },
      defaults: { weights: { quality: 6, cost: 2, time: 2 }, quality: { success: 0.7, judge: 0.3 } },
      partial: { weights: { quality: 6, cost: 5, time: 2 }, quality: { success: 0.7, judge: 0.3 } },
      unknown: false,
      negativeWeight: ["ranking weights must not be negative"],
      zeroWeights: ["ranking weights must not all be 0"],
      negativeShare: ["ranking quality shares must not be negative"],
      zeroShares: ["ranking quality shares must not all be 0"],
    });
  });
});
