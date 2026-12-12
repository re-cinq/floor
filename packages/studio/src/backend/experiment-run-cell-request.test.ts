import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { experimentRunCellHandler } from "./experiment-run-cell-request.js";
import { createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

describe("experiment.run_cell", () => {
  it("refuses a need file that leaves the experiment folder, naming the task and the need", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-run-cell-"));
    const { repo, startSha } = createSubjectRepo([]);
    const tasks = [{ id: "t-1", start_sha: startSha, needs: { ticket: { file: "../secret.md" } } }];

    vi.stubEnv("XDG_CACHE_HOME", mkdtempSync(join(tmpdir(), "experiment-run-cell-cache-")));
    writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha, { tasks }));
    const request = { id: "r1", type: "experiment.run_cell", experiment_id: "alpha", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" } as const;
    const refusal = await experimentRunCellHandler.handle({ ...IDLE_CONTEXT, collectionDir }, request).then(
      () => "not refused",
      (error: Error) => error.message,
    );

    expect(refusal).toBe("task t-1 need ticket leaves the experiment folder");
  });
});
