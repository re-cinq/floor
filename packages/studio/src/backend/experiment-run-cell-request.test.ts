import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { experimentRunCellHandler } from "./experiment-run-cell-request.js";
import { collectionView } from "./collection-view.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, packHashOf, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

const REQUEST = { id: "r1", type: "experiment.run_cell", experiment_id: "alpha", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" } as const;

const CELL_VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });
const contextOf = (collectionDir: string) => ({ ...IDLE_CONTEXT, readCollection: async () => CELL_VIEW, collectionDir });

async function refusalOf(collectionDir: string): Promise<string> {
  return experimentRunCellHandler.handle(contextOf(collectionDir), REQUEST).then(
    () => "not refused",
    (error: Error) => error.message,
  );
}

describe("experiment.run_cell", () => {
  it("refuses a need file that leaves the experiment folder, naming the task and the need", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-run-cell-"));
    const { repo, startSha } = createSubjectRepo([]);
    const tasks = [{ id: "t-1", start_sha: startSha, needs: { ticket: { file: "../secret.md" }, repo: { git: "subject" }, note: { value: "hello" } } }];

    vi.stubEnv("XDG_CACHE_HOME", mkdtempSync(join(tmpdir(), "experiment-run-cell-cache-")));
    writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha, { tasks }));

    expect(await refusalOf(collectionDir)).toBe("task t-1 need ticket leaves the experiment folder");
  });

  it("refuses a cell whose setup fails with the end of its output, leaving no prepared folder", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-run-cell-"));
    const cache = mkdtempSync(join(tmpdir(), "experiment-run-cell-cache-"));
    const { repo, startSha } = createSubjectRepo([]);

    vi.stubEnv("XDG_CACHE_HOME", cache);
    writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha, { subject: { repo, setup: "echo boom; exit 1", checks: [] } }));
    const refusal = await refusalOf(collectionDir);
    const prepared = join(cache, "floor-studio", "cells", packHashOf(collectionDir), "alpha", "prepared", `t-1-${startSha}`);

    expect({ refusal, prepared: existsSync(prepared) }).toEqual({ refusal: "setup failed: boom\n", prepared: false });
  });

  it("refuses a cell that is already running, whichever request came second", async () => {
    const collectionDir = mkdtempSync(join(tmpdir(), "experiment-run-cell-"));
    const { repo, startSha } = createSubjectRepo([]);

    vi.stubEnv("XDG_CACHE_HOME", mkdtempSync(join(tmpdir(), "experiment-run-cell-cache-")));
    writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha));
    const context = contextOf(collectionDir);
    const settled = await Promise.allSettled([experimentRunCellHandler.handle(context, REQUEST), experimentRunCellHandler.handle(context, { ...REQUEST, id: "r2" })]);
    const reasons = settled.map((outcome) => (outcome.status === "rejected" ? (outcome.reason as Error).message : "started"));

    expect(reasons).toContain("t-1/claude-haiku-5-5/rep-1 is already running");
  });
});
