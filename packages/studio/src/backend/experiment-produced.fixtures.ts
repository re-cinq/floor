import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { vi } from "vitest";
import { collectionView } from "./collection-view.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { cellCheckoutFolderOf, cellRunFolderOf } from "./experiments/cell-checkout.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { stationVersionOf } from "./experiments/station-version.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const CELL = { task: "t-1", arm: "claude-haiku-5-5", replicate: 1 };

export const PRODUCED_ASKED = { id: "p1", type: "experiment.produced", experiment_id: "alpha", ...CELL } as const;

export interface FinishedCell {
  produced: { name: string; found: boolean }[];
  /** What the agent left in the run folder, by path. */
  files: Record<string, string | Buffer>;
  /** Where the station declares its draft; `draft.md` when absent. */
  draftPath?: string;
  /** False leaves no cell.json, as for a cell that has not run. */
  finished?: boolean;
}

/** A pack whose experiment alpha has one finished cell, with its run folder under a private cache. */
export function packWithFinishedCell({ produced, files, draftPath = "draft.md", finished = true }: FinishedCell) {
  const view = collectionView(cellCollectionFiles().map((file) => ({ ...file, text: file.text.replace("path: draft.md", `path: ${draftPath}`) })), { hostKeys: [], groups: [] });
  const version = stationVersionOf(view, "flow", "work");
  const collectionDir = mkdtempSync(join(tmpdir(), "experiment-produced-"));
  const { repo, startSha } = createSubjectRepo([]);

  vi.stubEnv("XDG_CACHE_HOME", mkdtempSync(join(tmpdir(), "experiment-produced-cache-")));
  writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha));
  const resultFolder = cellFolderOf(collectionDir, "alpha", version, CELL);

  mkdirSync(resultFolder, { recursive: true });
  if (finished) writeFileSync(join(resultFolder, "cell.json"), JSON.stringify({ ...CELL, permission: "acceptEdits", state: "done", fingerprint: { station_version: version, prompt_sha256: "b", model: "m", cli_version: "1", start_sha: startSha }, outcome: "success", produced, exit_code: 0, wall_ms: 5, started_at: "2026-01-01T00:00:00Z" }));
  const runFolder = cellRunFolderOf(cellCheckoutFolderOf({ root: cellsRootOf(collectionDir), experiment: "alpha", version: version, ...CELL }));

  mkdirSync(runFolder, { recursive: true });

  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(runFolder, path)), { recursive: true });
    writeFileSync(join(runFolder, path), content);
  }

  return { collectionDir, runFolder, context: { ...IDLE_CONTEXT, readCollection: async () => view, collectionDir } };
}
