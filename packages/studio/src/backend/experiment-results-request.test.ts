import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CellResult } from "../protocol.js";
import { collectionView } from "./collection-view.js";
import { experimentResultsHandler } from "./experiment-results-request.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { stationVersionOf } from "./experiments/station-version.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });
const CURRENT = stationVersionOf(VIEW, "flow", "work");
const OLDER = "0123456789ab";

function cellOf(version: string, arm: string, startedAt: string): CellResult {
  return {
    task: "t-1",
    arm,
    replicate: 1,
    permission: "acceptEdits",
    state: "done",
    fingerprint: { station_version: version, prompt_sha256: "b", model: arm, cli_version: "1", start_sha: "c" },
    outcome: "success",
    produced: [],
    exit_code: 0,
    wall_ms: 5,
    started_at: startedAt,
  };
}

function storeCell(dir: string, cell: CellResult): void {
  const folder = join(dir, "experiments", "alpha", "cells", cell.fingerprint.station_version, cell.task, cell.arm, `rep-${cell.replicate}`);

  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "cell.json"), JSON.stringify(cell));
}

describe("experiment.results", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#station-version
  it("shows the current version's cells, and lists its versions newest first", async () => {
    const dir = mkdtempSync(join(tmpdir(), "experiment-results-"));
    const { repo, startSha } = createSubjectRepo([]);
    const old = cellOf(OLDER, "claude-haiku-5-5", "2026-01-01T00:00:00Z");
    const now = cellOf(CURRENT, "claude-haiku-5-5", "2026-02-01T00:00:00Z");

    writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha));
    [old, now].forEach((cell) => storeCell(dir, cell));
    const result = await experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha" });

    expect(result).toEqual({
      current: CURRENT,
      shown: CURRENT,
      versions: [
        { version: CURRENT, cells: 1, latest_at: now.started_at },
        { version: OLDER, cells: 1, latest_at: old.started_at },
      ],
      cells: [now],
    });
  });
});
