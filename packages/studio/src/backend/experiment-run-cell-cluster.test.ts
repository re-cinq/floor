import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectionView } from "./collection-view.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { experimentRunCellHandler } from "./experiment-run-cell-request.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const REQUEST = { id: "r1", type: "experiment.run_cell", experiment_id: "alpha", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" } as const;
const VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });

describe("experiment.run_cell on a cluster", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#runs-on
  it("is refused before anything else is checked", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-run-cell-"));
    const { repo, startSha } = createSubjectRepo([]);

    writeExperimentSetup(collectionDir, "alpha", { ...experimentSpec(repo, startSha), runs_on: { floor: "prod", cluster: "east" } });
    const refusal = await experimentRunCellHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir }, REQUEST).then(
      () => "not refused",
      (error: Error) => error.message,
    );

    expect(refusal).toBe("running on a cluster is not built yet");
  });
});
