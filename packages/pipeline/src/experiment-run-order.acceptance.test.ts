import { describe, expect, it } from "vitest";
import { cellsOf, experimentSchema, runOrderOf } from "./experiment.js";

const SHA = "a".repeat(40);

const EXPERIMENT = experimentSchema.parse({
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample", checks: [] },
  tasks: [
    { id: "t-b", start_sha: SHA, needs: { ticket: { file: "tasks/t-b.md" } } },
    { id: "t-a", start_sha: SHA, needs: { ticket: { file: "tasks/t-a.md" } } },
  ],
  arms: [{ model: "gpt-6", effort: "high" }, { model: "claude-haiku-5-5" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 10,
  judge: { model: "claude-opus-5-5" },
});

describe("runOrderOf", () => {
  it("sorts cells by replicate then task then arm in file order while cellsOf keeps its order", () => {
    expect({
      runOrder: runOrderOf(EXPERIMENT),
      cellsOrder: cellsOf(EXPERIMENT),
    }).toEqual({
      runOrder: [
        { task: "t-b", arm: "gpt-6-high", replicate: 1 },
        { task: "t-b", arm: "claude-haiku-5-5", replicate: 1 },
        { task: "t-a", arm: "gpt-6-high", replicate: 1 },
        { task: "t-a", arm: "claude-haiku-5-5", replicate: 1 },
        { task: "t-b", arm: "gpt-6-high", replicate: 2 },
        { task: "t-b", arm: "claude-haiku-5-5", replicate: 2 },
        { task: "t-a", arm: "gpt-6-high", replicate: 2 },
        { task: "t-a", arm: "claude-haiku-5-5", replicate: 2 },
      ],
      cellsOrder: [
        { task: "t-b", arm: "gpt-6-high", replicate: 1 },
        { task: "t-b", arm: "gpt-6-high", replicate: 2 },
        { task: "t-b", arm: "claude-haiku-5-5", replicate: 1 },
        { task: "t-b", arm: "claude-haiku-5-5", replicate: 2 },
        { task: "t-a", arm: "gpt-6-high", replicate: 1 },
        { task: "t-a", arm: "gpt-6-high", replicate: 2 },
        { task: "t-a", arm: "claude-haiku-5-5", replicate: 1 },
        { task: "t-a", arm: "claude-haiku-5-5", replicate: 2 },
      ],
    });
  });
});
