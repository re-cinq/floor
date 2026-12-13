import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CellResult } from "../protocol.js";
import { collectionView } from "./collection-view.js";
import { experimentListHandler } from "./experiment-list-request.js";
import { experimentResultsHandler, pushScoredCell } from "./experiment-results-request.js";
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

function storeCell(dir: string, cell: CellResult, id = "alpha"): void {
  const folder = join(dir, "experiments", id, "cells", cell.fingerprint.station_version, cell.task, cell.arm, `rep-${cell.replicate}`);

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
      judge_cost_usd: 0,
      summary: expect.objectContaining({ version: CURRENT }),
    });
  });

  it("answers the summary of the shown version, one arm per model", async () => {
    const dir = mkdtempSync(join(tmpdir(), "experiment-results-"));
    const { repo, startSha } = createSubjectRepo([]);

    writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha, { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }] }));
    [cellOf(OLDER, "claude-haiku-5-5", "2026-01-01T00:00:00Z"), cellOf(CURRENT, "claude-sonnet-5-5", "2026-02-01T00:00:00Z")].forEach((cell) => storeCell(dir, cell));
    const context = { ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir };
    const current = await experimentResultsHandler.handle(context, { id: "r1", type: "experiment.results", experiment_id: "alpha" });
    const older = await experimentResultsHandler.handle(context, { id: "r2", type: "experiment.results", experiment_id: "alpha", version: OLDER });

    const { arms: currentArms } = current.summary;
    const { arms: olderArms, version: olderVersion } = older.summary;

    expect({ now: currentArms.map(({ arm, rank, working }) => ({ arm, rank, working })), olderVersion, olderArms: olderArms.map(({ arm }) => arm) }).toEqual({
      now: [{ arm: "claude-sonnet-5-5", rank: 1, working: 1 }],
      olderVersion: OLDER,
      olderArms: ["claude-haiku-5-5"],
    });
  });
});

describe("experiment.results and summary.json", () => {
  it("writes summary.json for the current version when it is missing, holding the summary it answers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "experiment-results-"));
    const { repo, startSha } = createSubjectRepo([]);

    writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha));
    storeCell(dir, cellOf(CURRENT, "claude-haiku-5-5", "2026-02-01T00:00:00Z"));
    const { summary } = await experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha" });

    expect(JSON.parse(readFileSync(join(dir, "experiments", "alpha", "summary.json"), "utf8"))).toEqual(summary);
  });
});

describe("pushScoredCell", () => {
  it("warns that the summary of alpha was not written and still pushes the cell when the collection cannot be read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "experiment-results-"));
    const { repo, startSha } = createSubjectRepo([]);
    const said: unknown[] = [];
    const cell = cellOf(CURRENT, "claude-haiku-5-5", "2026-02-01T00:00:00Z");

    writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha));
    const context = { ...IDLE_CONTEXT, collectionDir: dir, readCollection: () => Promise.reject(new Error("collection unreadable")), warn: (line: string) => said.push(line), broadcast: (frame: unknown) => said.push(frame) };
    await pushScoredCell(context, "alpha", cell);

    expect(said).toEqual(["the summary of alpha was not written: collection unreadable", { type: "experiment.cell", experiment_id: "alpha", cell }]);
  });
});

describe("experiment.list with stored cells", () => {
  const listed = (dir: string, readCollection: () => Promise<typeof VIEW>) => experimentListHandler.handle({ ...IDLE_CONTEXT, readCollection, collectionDir: dir }, { id: "l1", type: "experiment.list" });

  function packOfTwo(): string {
    const dir = mkdtempSync(join(tmpdir(), "experiment-results-"));
    const { repo, startSha } = createSubjectRepo([]);

    ["alpha", "beta"].forEach((id) => writeExperimentSetup(dir, id, experimentSpec(repo, startSha)));
    storeCell(dir, cellOf(CURRENT, "claude-haiku-5-5", "2026-01-01T00:00:00Z"));
    storeCell(dir, cellOf(OLDER, "claude-haiku-5-5", "2026-01-01T00:00:00Z"), "beta");

    return dir;
  }

  it("reads the collection once for two experiments, alpha current and beta older", async () => {
    let reads = 0;
    const listing = await listed(packOfTwo(), async () => {
      reads += 1;

      return VIEW;
    });

    expect({ reads, listing }).toEqual({
      reads: 1,
      listing: [
        { id: "alpha", line: "flow", station: "work", latest_at: "2026-01-01T00:00:00Z", state: "current" },
        { id: "beta", line: "flow", station: "work", latest_at: "2026-01-01T00:00:00Z", state: "older" },
      ],
    });
  });

  it("lists both experiments with no state when the collection cannot be read", async () => {
    const listing = await listed(packOfTwo(), () => Promise.reject(new Error("collection unreadable")));

    expect(listing).toEqual([
      { id: "alpha", line: "flow" },
      { id: "beta", line: "flow" },
    ]);
  });
});

describe("experiment.results refuses", () => {
  const refusedOf = (answer: Promise<unknown>): Promise<string> =>
    answer.then(
      () => "not refused",
      (error: Error) => error.message,
    );

  function storedPack(): string {
    const dir = mkdtempSync(join(tmpdir(), "experiment-results-"));
    const { repo, startSha } = createSubjectRepo([]);

    writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha));
    storeCell(dir, cellOf(OLDER, "claude-haiku-5-5", "2026-01-01T00:00:00Z"));

    return dir;
  }

  it("an experiment id that climbs out of the experiments folder", async () => {
    const dir = storedPack();
    const climbing = "../experiments/alpha";
    const reason = await refusedOf(experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: join(dir, "pack") }, { id: "r1", type: "experiment.results", experiment_id: climbing }));

    expect(reason).toBe(`experiment id "${climbing}" must be letters, digits, dots, dashes and underscores`);
  });

  it("a version that climbs out of the cells folder, though the folder it names holds cells", async () => {
    const dir = storedPack();
    const climbing = `../cells/${OLDER}`;
    const reason = await refusedOf(experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha", version: climbing }));

    expect(reason).toBe(`alpha has no results for version ${climbing}`);
  });

  it("an experiment that does not exist", async () => {
    const dir = storedPack();
    const reason = await refusedOf(experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "beta" }));

    expect(reason).toBe(`experiment "beta" does not exist`);
  });

  it("when the collection cannot be read, rather than answer with no current version", async () => {
    const dir = storedPack();
    const reason = await refusedOf(
      experimentResultsHandler.handle(
        {
          ...IDLE_CONTEXT,
          readCollection: async () => {
            throw new Error("collection unreadable");
          },
          collectionDir: dir,
        },
        { id: "r1", type: "experiment.results", experiment_id: "alpha" },
      ),
    );

    expect(reason).toBe("collection unreadable");
  });
});
