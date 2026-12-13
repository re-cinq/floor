import { describe, expect, it } from "vitest";
import type { Experiment } from "@re-cinq/floor-pipeline";
import type { CollectionView } from "../../view.js";
import { clusterNameProblemsOf, modelSlugOf } from "./cluster-names.js";

const experiment = (model: string, effort?: string): Experiment =>
  ({ id: "alpha", line: "review", station: "work", arms: [{ model, effort }], tasks: [], runs_on: { floor: "f", cluster: "c" } }) as unknown as Experiment;

const collection = (lines: string[], agents: string[], agentDefinition = "coder"): CollectionView =>
  ({
    lines: lines.map((id) => ({ id, nodes: [{ id: "work", station: "work", agentDefinition, outcomes: [], needs: [], produces: [], events: {} }] })),
    agents: agents.map((name) => ({ name })),
  }) as unknown as CollectionView;

describe("clusterNameProblemsOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("names a generated line id the pack already has", async () => {
    expect(await clusterNameProblemsOf(experiment("m"), collection(["review", "experiment--alpha--work"], []))).toEqual(["experiment--alpha--work is already in the pack"]);
  });

  it("names a generated agent id the pack already has, slugging the model and adding the effort", async () => {
    expect(await clusterNameProblemsOf(experiment("GPT 6.1", "high"), collection(["review"], ["coder--gpt-6-1--high"]))).toEqual(["coder--gpt-6-1--high is already in the pack"]);
  });

  it("names an arm whose branch git refuses", async () => {
    expect(await clusterNameProblemsOf(experiment("a..b"), collection(["review"], []))).toEqual(["arm a..b gives a branch name git refuses"]);
  });

  it("finds nothing wrong with a clean pack", async () => {
    expect(await clusterNameProblemsOf(experiment("claude-haiku-5-5"), collection(["review"], ["coder"]))).toEqual([]);
  });

  it("slugs a model to lower case with other characters as dashes", () => {
    expect(modelSlugOf("Gemini/2.5 Pro")).toBe("gemini-2-5-pro");
  });
});
