import { describe, expect, it } from "vitest";
import { cellsOf, experimentSchema, planOf } from "./experiment.js";

const SHA = "a".repeat(40);

const FILE = {
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample", setup: "npm ci", checks: [{ name: "test", command: "npm test", timeout_minutes: 15 }] },
  tasks: [
    { id: "t-1", start_sha: SHA, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
    { id: "t-2", start_sha: SHA, needs: { ticket: { file: "tasks/t-2.md" } } },
  ],
  arms: [{ model: "claude-sonnet-5-5" }, { model: "gpt-6", effort: "high" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 10,
  judge: { model: "claude-opus-5-5" },
};

describe("cellsOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("expands the file into one cell for each task, arm and replicate", () => {
    const cells = cellsOf(experimentSchema.parse(FILE));

    expect({ count: cells.length, first: cells[0], last: cells[7] }).toEqual({
      count: 8,
      first: { task: "t-1", arm: "claude-sonnet-5-5", replicate: 1 },
      last: { task: "t-2", arm: "gpt-6-high", replicate: 2 },
    });
  });
});

describe("planOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("lists the cells with their count and an estimate of the waves and the most it can cost", () => {
    const plan = planOf(experimentSchema.parse({ ...FILE, parallel: 3, budget_usd: 12 }));

    expect({ id: plan.id, count: plan.count, cells: plan.cells.length, estimate: plan.estimate }).toEqual({
      id: "alpha",
      count: 8,
      cells: 8,
      estimate: { waves: 3, maxCostUsd: 12 },
    });
  });
});
