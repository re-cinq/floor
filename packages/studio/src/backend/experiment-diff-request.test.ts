import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectionView } from "./collection-view.js";
import { experimentDiffHandler } from "./experiment-diff-request.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const CELL_VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });
const contextOf = (collectionDir: string) => ({ ...IDLE_CONTEXT, readCollection: async () => CELL_VIEW, collectionDir });
const ASKED = { id: "d1", type: "experiment.diff", experiment_id: "alpha", task: "t-1", arm: "claude-haiku-5-5", replicate: 1 } as const;

const answerOf = (answer: Promise<{ patch: string }>): Promise<{ patch: string } | { refused: string }> =>
  answer.then(
    (result) => result,
    (error: Error) => ({ refused: error.message }),
  );

function alphaPack(): string {
  const collectionDir = mkdtempSync(join(tmpdir(), "experiment-diff-"));
  const { repo, startSha } = createSubjectRepo([]);

  writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha));

  return collectionDir;
}

describe("experiment.diff refuses what is not a cell of the experiment", () => {
  it("refuses an experiment id that climbs out of the experiments folder", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-diff-"));
    const { repo, startSha } = createSubjectRepo([]);
    const climbing = "../../experiments/outside";

    writeExperimentSetup(collectionDir, "outside", experimentSpec(repo, startSha));

    expect(await answerOf(experimentDiffHandler.handle(contextOf(join(collectionDir, "pack")), { ...ASKED, experiment_id: climbing }))).toEqual({
      refused: `experiment id "${climbing}" must be letters, digits, dots, dashes and underscores`,
    });
  });

  it("refuses a task or arm that climbs out of the cells folder, and reads no patch there", async () => {
    const collectionDir = alphaPack();
    const outside = join(collectionDir, "experiments", "rep-1");

    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "diff.patch"), "not a cell patch\n");

    expect(await answerOf(experimentDiffHandler.handle(contextOf(collectionDir), { ...ASKED, task: "../..", arm: ".." }))).toEqual({ refused: "../../../rep-1 is not a cell of alpha" });
  });

  it("refuses a replicate the experiment does not have", async () => {
    expect(await answerOf(experimentDiffHandler.handle(contextOf(alphaPack()), { ...ASKED, replicate: 99 }))).toEqual({ refused: "t-1/claude-haiku-5-5/rep-99 is not a cell of alpha" });
  });

  it("refuses an experiment that does not exist", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-diff-"));

    expect(await answerOf(experimentDiffHandler.handle(contextOf(collectionDir), { ...ASKED, experiment_id: "missing" }))).toEqual({ refused: 'experiment "missing" does not exist' });
  });

  it("refuses a frame whose replicate is not a whole number, or that lacks the task, naming the field", async () => {
    const context = contextOf(mkdtempSync(join(tmpdir(), "experiment-diff-")));
    const withoutTask = Object.fromEntries(Object.entries(ASKED).filter(([key]) => key !== "task"));

    expect([await answerFrame(JSON.stringify({ ...ASKED, replicate: "1" }), context), await answerFrame(JSON.stringify(withoutTask), context)]).toEqual([
      { id: "d1", type: "refused", reason: expect.stringContaining("replicate") },
      { id: "d1", type: "refused", reason: expect.stringContaining("task") },
    ]);
  });
});
