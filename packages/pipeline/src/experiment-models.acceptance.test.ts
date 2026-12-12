import { describe, expect, it } from "vitest";
import { experimentSchema, validateExperiment, type CollectionShape } from "./experiment.js";

const SHA = "a".repeat(40);

const COLLECTION: CollectionShape = {
  "review-loop": {
    draft: {
      kind: "agent",
      outcomes: [],
      needs: [
        { name: "ticket", optional: false },
        { name: "repo", optional: false },
      ],
    },
  },
};

function experimentWithArms(arms: { model: string; effort?: string }[]) {
  return experimentSchema.parse({
    id: "alpha",
    line: "review-loop",
    station: "draft",
    runs_on: "local",
    subject: { repo: "~/src/sample", checks: [] },
    tasks: [{ id: "t-1", start_sha: SHA, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } }],
    arms,
    replicates: 1,
    parallel: 1,
    budget_usd: 10,
    judge: { model: "claude-opus-5-5" },
  });
}

describe("experiment arm validation", () => {
  it("reports pick at least one model when arms is empty and <model> is picked twice only when model and effort match", () => {
    const empty = validateExperiment(experimentWithArms([]), COLLECTION);
    const sameWithoutEffort = validateExperiment(experimentWithArms([{ model: "claude-sonnet-5-5" }, { model: "claude-sonnet-5-5" }]), COLLECTION);
    const sameWithSameEffort = validateExperiment(experimentWithArms([{ model: "claude-sonnet-5-5", effort: "high" }, { model: "claude-sonnet-5-5", effort: "high" }]), COLLECTION);
    const sameWithDifferentEfforts = validateExperiment(experimentWithArms([{ model: "claude-sonnet-5-5" }, { model: "claude-sonnet-5-5", effort: "high" }]), COLLECTION);

    expect({ empty, sameWithoutEffort, sameWithSameEffort, sameWithDifferentEfforts }).toEqual({
      empty: ["pick at least one model"],
      sameWithoutEffort: ["claude-sonnet-5-5 is picked twice"],
      sameWithSameEffort: ["claude-sonnet-5-5 is picked twice"],
      sameWithDifferentEfforts: [],
    });
  });
});
