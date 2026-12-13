import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Summary } from "../protocol.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { collectionView } from "./collection-view.js";
import { stationVersionOf } from "./experiments/station-version.js";
import { experimentListHandler } from "./experiment-list-request.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";

const PACK_VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });
const CURRENT_STATION_VERSION = stationVersionOf(PACK_VIEW, "flow", "work");
const OLDER_STATION_VERSION = "0123456789ab";
const scratches: string[] = [];

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function scratchPack(): { dir: string; repo: string; startSha: string } {
  const dir = mkdtempSync(join(tmpdir(), "experiment-list-acc-"));
  const { repo, startSha } = createSubjectRepo(scratches);

  scratches.push(dir);

  return { dir, repo, startSha };
}

function writeCell(dir: string, id: string, fields: { version: string; arm: string; startedAt: string }): void {
  const folder = join(dir, "experiments", id, "cells", fields.version, "t-1", fields.arm, "rep-1");

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({
      task: "t-1",
      arm: fields.arm,
      replicate: 1,
      permission: "acceptEdits",
      state: "done",
      fingerprint: { station_version: fields.version, prompt_sha256: "b", model: fields.arm, cli_version: "1", start_sha: "c" },
      outcome: "success",
      produced: [],
      exit_code: 0,
      wall_ms: 5,
      started_at: fields.startedAt,
    }),
  );
}

function writeRankSummary(dir: string, id: string, bestArm: string, runnerUp: string): void {
  const spread = { p25: 5, median: 5, p75: 5 };
  const summary: Summary = {
    version: CURRENT_STATION_VERSION,
    weights: { quality: 6, cost: 2, time: 2 },
    arms: [
      { arm: runnerUp, cells: 1, errors: 0, working: 0, success_rate: 0, judge_mean: null, quality: 0, cost_usd: null, wall_ms: spread, cost_per_working_usd: null, few: true, score: 0, rank: 2 },
      { arm: bestArm, cells: 1, errors: 0, working: 1, success_rate: 1, judge_mean: null, quality: 1, cost_usd: null, wall_ms: spread, cost_per_working_usd: null, few: true, score: 1, rank: 1 },
    ],
    judge_cost_usd: 0,
  };

  writeFileSync(join(dir, "experiments", id, "summary.json"), JSON.stringify(summary));
}

async function listIn(dir: string): Promise<Record<string, unknown>[]> {
  const listing = await experimentListHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => PACK_VIEW, collectionDir: dir }, { id: "list-acc", type: "experiment.list" });

  return listing.map((entry) => Object.fromEntries(Object.entries(entry)));
}

function hasField(listing: Record<string, unknown>[], targetId: string, key: string): boolean {
  const found = listing.find(({ id }) => id === targetId);

  return found !== undefined && key in found;
}

describe("experiment.list acceptance", () => {
  it("gives latest_at as the newest started_at across two versions' cells and leaves it out with no cell", async () => {
    const { dir, repo, startSha } = scratchPack();

    writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha));
    writeExperimentSetup(dir, "empty", experimentSpec(repo, startSha));
    writeCell(dir, "alpha", { version: OLDER_STATION_VERSION, arm: "claude-haiku-5-5", startedAt: "2026-12-05T09:00:00.000Z" });
    writeCell(dir, "alpha", { version: CURRENT_STATION_VERSION, arm: "claude-haiku-5-5", startedAt: "2026-12-01T08:00:00.000Z" });
    writeCell(dir, "alpha", { version: CURRENT_STATION_VERSION, arm: "claude-sonnet-5-5", startedAt: "2026-12-03T12:00:00.000Z" });

    const listing = await listIn(dir);
    const alpha = listing.find(({ id }) => id === "alpha");
    const empty = listing.find(({ id }) => id === "empty");

    expect({
      latestAt: alpha?.latest_at,
      emptyHasLatestAt: hasField(listing, "empty", "latest_at"),
      emptyStation: empty?.station,
    }).toEqual({
      latestAt: "2026-12-05T09:00:00.000Z",
      emptyHasLatestAt: false,
      emptyStation: "work",
    });
  });

  it("gives best_arm from summary.json, leaves it out when missing or unreadable, and leaves out state when the line left the pack", async () => {
    const { dir, repo, startSha } = scratchPack();

    ["ranked", "without-summary", "corrupt-summary"].forEach((id) => {
      writeExperimentSetup(dir, id, experimentSpec(repo, startSha));
      writeCell(dir, id, { version: CURRENT_STATION_VERSION, arm: "claude-sonnet-5-5", startedAt: "2026-12-02T12:00:00.000Z" });
    });
    writeRankSummary(dir, "ranked", "claude-sonnet-5-5", "claude-haiku-5-5");
    writeFileSync(join(dir, "experiments", "corrupt-summary", "summary.json"), "{not json");

    writeExperimentSetup(dir, "left-pack", experimentSpec(repo, startSha, { line: "retired-line", station: "work" }));
    writeCell(dir, "left-pack", { version: OLDER_STATION_VERSION, arm: "claude-haiku-5-5", startedAt: "2026-12-02T12:00:00.000Z" });

    const listing = await listIn(dir);

    expect({
      rankedBestArm: listing.find(({ id }) => id === "ranked")?.best_arm,
      withoutSummaryHasBestArm: hasField(listing, "without-summary", "best_arm"),
      corruptSummaryHasBestArm: hasField(listing, "corrupt-summary", "best_arm"),
      leftPackHasState: hasField(listing, "left-pack", "state"),
    }).toEqual({
      rankedBestArm: "claude-sonnet-5-5",
      withoutSummaryHasBestArm: false,
      corruptSummaryHasBestArm: false,
      leftPackHasState: false,
    });
  });
});
