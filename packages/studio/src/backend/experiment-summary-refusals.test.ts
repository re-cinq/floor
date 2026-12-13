import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CellResult } from "../protocol.js";
import { collectionView } from "./collection-view.js";
import { experimentResultsHandler } from "./experiment-results-request.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { stationVersionOf } from "./experiments/station-version.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });
const CURRENT = stationVersionOf(VIEW, "flow", "work");
const STALE_SUMMARY = `{"stale":true}\n`;

function packWith(overrides: Record<string, unknown> = {}): { dir: string; summaryFile: string } {
  const dir = mkdtempSync(join(tmpdir(), "experiment-summary-refusals-"));
  const { repo, startSha } = createSubjectRepo([]);

  writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha, { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }], replicates: 2, ...overrides }));
  [cellOf("claude-haiku-5-5", 1, 100), cellOf("claude-haiku-5-5", 2, 200), cellOf("claude-sonnet-5-5", 1, 300), cellOf("claude-sonnet-5-5", 2, 400)].forEach((cell) => {
    const folder = join(dir, "experiments", "alpha", "cells", CURRENT, cell.task, cell.arm, `rep-${cell.replicate}`);

    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "cell.json"), JSON.stringify(cell));
  });

  return { dir, summaryFile: join(dir, "experiments", "alpha", "summary.json") };
}

function cellOf(arm: string, replicate: number, wallMs: number): CellResult {
  return {
    task: "t-1",
    arm,
    replicate,
    permission: "acceptEdits",
    state: "done",
    fingerprint: { station_version: CURRENT, prompt_sha256: "b", model: arm, cli_version: "1", start_sha: "c" },
    outcome: "success",
    produced: [],
    exit_code: 0,
    cost_usd: wallMs / 1000,
    wall_ms: wallMs,
    started_at: "2026-02-01T00:00:00Z",
  };
}

describe("experiment.results refuses without touching summary.json", () => {
  it("leaves summary.json as it was when it refuses a version that has no results", async () => {
    const { dir, summaryFile } = packWith();

    writeFileSync(summaryFile, STALE_SUMMARY);
    const reason = await experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha", version: "fffffffffff0" }).then(
      () => "not refused",
      (error: Error) => error.message,
    );

    expect({ reason, summary: readFileSync(summaryFile, "utf8") }).toEqual({ reason: "alpha has no results for version fffffffffff0", summary: STALE_SUMMARY });
  });

  it("writes no summary.json when it refuses because the collection cannot be read", async () => {
    const { dir, summaryFile } = packWith();
    const readCollection = () => Promise.reject(new Error("collection unreadable"));
    const reason = await experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha" }).then(
      () => "not refused",
      (error: Error) => error.message,
    );

    expect({ reason, written: existsSync(summaryFile) }).toEqual({ reason: "collection unreadable", written: false });
  });

  it("never answers or stores a score that is not a number for a stored experiment whose ranking weights are all 0", async () => {
    const { dir, summaryFile } = packWith({ ranking: { weights: { quality: 0, cost: 0, time: 0 } } });
    const answered = await experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha" }).then(
      ({ summary }) => (summary.arms.every(({ score }) => Number.isFinite(score)) ? "finite scores" : "a score that is not a number"),
      () => "refused",
    );
    const stored = existsSync(summaryFile) ? (JSON.parse(readFileSync(summaryFile, "utf8")) as { arms: { score: unknown }[] }).arms.every(({ score }) => Number.isFinite(score)) : true;

    expect({ answered: ["finite scores", "refused"].includes(answered) ? "ok" : answered, storedFinite: stored }).toEqual({ answered: "ok", storedFinite: true });
  });
});

describe("experiment.results reads no judge grade outside 1-5", () => {
  it("leaves out of judge_mean a judge.json whose grades are not on the 1-5 scale", async () => {
    const { dir } = packWith();
    const folder = join(dir, "experiments", "alpha", "cells", CURRENT, "t-1", "claude-haiku-5-5", "rep-1");

    writeFileSync(join(folder, "judge.json"), JSON.stringify({ model: "claude-opus-5-5", correctness: 50, completeness: 50, rationale: "Graded.", cost_usd: 0.1 }));
    const {
      summary: { arms },
    } = await experimentResultsHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => VIEW, collectionDir: dir }, { id: "r1", type: "experiment.results", experiment_id: "alpha" });

    expect(arms.find(({ arm }) => arm === "claude-haiku-5-5")?.judge_mean).toBeNull();
  });
});

describe("experiment.validate refuses a ranking that is not one", () => {
  const problemsOf = async (ranking: unknown): Promise<string[]> => {
    const frame = (await answerFrame(JSON.stringify({ id: "v1", type: "experiment.validate", experiment: { id: "alpha", ...experimentSpec("/nonexistent-repo", "a".repeat(40), { ranking }) } }), IDLE_CONTEXT)) as {
      result?: { problems: string[] };
    };

    return frame.result?.problems ?? [];
  };

  it("names a weight that is not a number and a key the weights do not have", async () => {
    expect({ textWeight: await problemsOf({ weights: { cost: "2" } }), unknownKey: await problemsOf({ weights: { speed: 1 } }) }).toEqual({
      textWeight: [expect.stringMatching(/^ranking\.weights\.cost: /)],
      unknownKey: [expect.stringMatching(/^ranking\.weights: .*speed/)],
    });
  });
});
