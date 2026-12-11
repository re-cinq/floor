import { describe, expect, it } from "vitest";
import { pipelineYaml } from "./collection.fixtures.js";
import { collectionOnDisk, NEW_AGENT } from "./collection-directory.fixtures.js";
import { lintCollectionDirectory, readCollectionDirectory } from "./lint-directory.js";

const PIPELINE_YAML = pipelineYaml("acme-flow", "acme-worker");

describe("lintCollectionDirectory and readCollectionDirectory skipping experiments/", () => {
  it("skips experiments/ when linting and reading a collection, including markdown, YAML, and assembly-line.yaml inside it", async () => {
    const root = collectionOnDisk({
      "acme-flow/assembly-line.yaml": PIPELINE_YAML,
      "acme-flow/agents/acme-worker.md": NEW_AGENT,
      "experiments/draft-models/experiment.json": JSON.stringify({ id: "draft-models", line: "acme-flow", station: "work" }),
      "experiments/draft-models/plan.json": JSON.stringify({ cells: [] }),
      "experiments/draft-models/.gitignore": `transcript.jsonl
diff.patch`,
      "experiments/draft-models/tasks/93.md": "# Task 93",
      "experiments/draft-models/notes.yaml": "note: keep me out of collection lint",
      "experiments/draft-models/assembly-line.yaml": pipelineYaml("nested-ignored", "acme-worker"),
    });

    const linted = await lintCollectionDirectory(root);
    const read = await readCollectionDirectory(root, { hostKeys: [], env: {} });

    expect({
      lintRefused: linted.refused,
      lintCounts: linted.counts,
      readRefused: read.refused,
      readLines: read.pipelines.map((entry) => entry.line?.id),
    }).toEqual({
      lintRefused: [],
      lintCounts: { agents: 1, pipelines: 1, extensions: 0 },
      readRefused: [],
      readLines: ["acme-flow"],
    });
  });
});
