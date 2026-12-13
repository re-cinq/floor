// @vitest-environment jsdom
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionView } from "../../../src/backend/collection-view";
import { cellCollectionFiles } from "../../../src/backend/experiment-run-cell.fixtures";
import { stationVersionOf } from "../../../src/backend/experiments/station-version";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  vi.unstubAllEnvs();
  scratches.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

interface SeededCell {
  task: string;
  arm: string;
  replicate: number;
  outcomeMatches?: boolean;
  costUsd?: number;
  wallMs: number;
  grade?: number;
  judgeError?: string;
}

function seedRankingExperiment() {
  const files = cellCollectionFiles();
  const dir = collectionOnDisk(files);
  const { repoPath, commitSha } = createGitSubjectRepo();
  const version = stationVersionOf(collectionView(files, { hostKeys: [], groups: [] }), "flow", "work");
  const arms = [{ model: "claude-sonnet-5-5" }, { model: "claude-haiku-5-5" }, { model: "claude-opus-5-5" }];

  scratches.push(dir);
  const experimentFile = writeExperimentFile(dir, {
    id: "alpha",
    line: "flow",
    station: "work",
    repoPath,
    commitSha,
    replicates: 2,
    arms,
    tasks: ["t-1", "t-2", "t-3", "t-4"].map((id) => ({ id, startSha: commitSha, needs: { ticket: { file: `tasks/${id}.md` }, repo: { git: "subject" }, note: { value: "hello" } } })),
  });
  const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;

  delete (stored["subject"] as Record<string, unknown>)["setup"];
  writeFileSync(experimentFile, JSON.stringify({ ...stored, judge: { model: "claude-opus-5-5" } }, null, 2));

  const pairs = [
    { task: "t-1", replicate: 1 },
    { task: "t-1", replicate: 2 },
    { task: "t-2", replicate: 1 },
    { task: "t-2", replicate: 2 },
    { task: "t-3", replicate: 1 },
    { task: "t-3", replicate: 2 },
  ];
  const sonnetCosts = [0.1, 0.2, 0.2, 0.4, 0.4, 0.8];
  const sonnetTimes = [1000, 2000, 2000, 4000, 4000, 8000];
  const haikuCosts = [0.05, 0.1, 0.1, 0.2, 0.2, 0.4];
  const haikuTimes = [500, 1000, 1000, 2000, 2000, 4000];
  const haikuWorking = [true, true, true, false, false, false];

  pairs.forEach((pair, index) => {
    writeDoneCell(dir, version, commitSha, { ...pair, arm: "claude-sonnet-5-5", costUsd: sonnetCosts[index], wallMs: sonnetTimes[index], outcomeMatches: true, grade: 5 });
    writeDoneCell(dir, version, commitSha, { ...pair, arm: "claude-haiku-5-5", costUsd: haikuCosts[index], wallMs: haikuTimes[index], outcomeMatches: haikuWorking[index], grade: 3 });
  });
  writeErrorCell(dir, version, commitSha, { task: "t-4", replicate: 1, arm: "claude-haiku-5-5", wallMs: 500 });
  writeDoneCell(dir, version, commitSha, { task: "t-1", replicate: 1, arm: "claude-opus-5-5", wallMs: 1000, outcomeMatches: true, judgeError: "not graded" });

  return { dir, files };
}

function writeDoneCell(dir: string, version: string, startSha: string, seed: SeededCell) {
  const folder = join(dir, "experiments", "alpha", "cells", version, seed.task, seed.arm, `rep-${seed.replicate}`);

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({
      task: seed.task,
      arm: seed.arm,
      replicate: seed.replicate,
      permission: "acceptEdits",
      state: "done",
      outcome: "success",
      fingerprint: { station_version: version, prompt_sha256: "p", model: seed.arm, cli_version: "2.1.0", start_sha: startSha },
      produced: [],
      exit_code: 0,
      ...(seed.costUsd === undefined ? {} : { cost_usd: seed.costUsd }),
      ...(seed.outcomeMatches === undefined ? {} : { outcome_matches: seed.outcomeMatches }),
      wall_ms: seed.wallMs,
      started_at: "2026-12-12T00:00:00.000Z",
    }),
  );

  if (seed.grade !== undefined) {
    writeFileSync(
      join(folder, "judge.json"),
      JSON.stringify({ model: "claude-opus-5-5", correctness: seed.grade, completeness: seed.grade, closeness: seed.grade, rationale: "Reviewed.", cost_usd: 0.05 }),
    );

    return;
  }

  if (seed.judgeError !== undefined) {
    writeFileSync(join(folder, "judge.json"), JSON.stringify({ model: "claude-opus-5-5", error: seed.judgeError }));
  }
}

function writeErrorCell(dir: string, version: string, startSha: string, seed: { task: string; arm: string; replicate: number; wallMs: number }) {
  const folder = join(dir, "experiments", "alpha", "cells", version, seed.task, seed.arm, `rep-${seed.replicate}`);

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({
      task: seed.task,
      arm: seed.arm,
      replicate: seed.replicate,
      permission: "acceptEdits",
      state: "error",
      reason: "rate limit",
      fingerprint: { station_version: version, prompt_sha256: "p", model: seed.arm, cli_version: "2.1.0", start_sha: startSha },
      produced: [],
      exit_code: 1,
      wall_ms: seed.wallMs,
      started_at: "2026-12-12T00:00:00.000Z",
    }),
  );
}

describe("App experiment ranking table", () => {
  it("shows the Ranking table above the cells with ranks, counts, worked share, judge mean, cost and time spreads, unpriced, few cells, and weights line", async () => {
    const { dir, files } = seedRankingExperiment();

    await openPage(files, { dir, floor: null });
    await userEvent.click(await screen.findByRole("link", { name: /^alpha/ }));
    await userEvent.click(await screen.findByRole("tab", { name: /^results$/i }));

    const panel = await screen.findByRole("tabpanel", { name: /^results$/i });
    const tables = await within(panel).findAllByRole("table");
    const rankingTable = tables[0] as HTMLElement;
    const headers = within(rankingTable).getAllByRole("columnheader").map((header) => header.textContent);
    const rows = within(rankingTable).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent));
    const weightsLine = await within(panel).findByText("Weights: quality 6, cost 2, time 2");

    expect({
      tableCount: tables.length,
      headers,
      rowCount: rows.length,
      firstRow: rows[0],
      secondRow: rows[1],
      thirdRow: rows[2],
      weightsText: weightsLine.textContent,
    }).toEqual({
      tableCount: 2,
      headers: ["Rank", "Model", "Cells", "Worked", "Judge", "Cost", "Time", "Cost per working result", "Score"],
      rowCount: 3,
      firstRow: [
        "1",
        "claude-sonnet-5-5",
        "6",
        "100%",
        "5.0",
        expect.stringMatching(/\$0\.30.*\$0\.20–\$0\.40/),
        expect.stringMatching(/3\.0s.*2\.0s–4\.0s/),
        "$0.35",
        expect.stringMatching(/^0\.60?$/),
      ],
      secondRow: [
        "2",
        "claude-haiku-5-5",
        "6 · 1 error",
        "50%",
        "3.0",
        expect.stringMatching(/\$0\.15.*\$0\.10–\$0\.20/),
        expect.stringMatching(/1\.5s.*1\.0s–2\.0s/),
        "$0.35",
        expect.stringMatching(/^0\.40?$/),
      ],
      thirdRow: [
        "3",
        expect.stringMatching(/claude-opus-5-5.*few cells/),
        "1",
        "100%",
        "–",
        "unpriced",
        expect.stringContaining("1.0s"),
        "unpriced",
        expect.stringMatching(/^0\.80?$/),
      ],
      weightsText: "Weights: quality 6, cost 2, time 2",
    });
  });
});
