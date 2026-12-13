import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentMarkdown } from "./collection-view.fixtures.js";
import * as cellFixtures from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const scratches: string[] = [];

afterEach(() => cleanupStudios());

function fakeClaudeSummaryEnv() {
  const result = JSON.stringify({ type: "result", total_cost_usd: 0.25, result: ["Done.", "LORE_NODE_RESULT: success"].join(cellFixtures.NEWLINE) });

  return cellFixtures.isolatedCellEnv(
    scratches,
    ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `printf '%s%s' '${result}' '${cellFixtures.NEWLINE}'`, ""].join(cellFixtures.NEWLINE),
  );
}

describe("experiment summary in Studio", () => {
  it("reports negative ranking weights through experiment.validate", async () => {
    const env = fakeClaudeSummaryEnv();
    const { repo, startSha } = cellFixtures.createSubjectRepo(scratches);
    const { client } = await cellFixtures.openExperimentStudio(cellFixtures.cellCollectionFiles(), env.runEnv, scratches);

    const reply = await cellFixtures.sendRequest(client, {
      id: "val-ranking",
      type: "experiment.validate",
      experiment: { id: "alpha", ...cellFixtures.experimentSpec(repo, startSha, { ranking: { weights: { cost: -1 } } }) },
    });

    expect({ type: reply.type, problems: (reply.result as { problems: string[] }).problems }).toEqual({
      type: "result",
      problems: ["ranking weights must not be negative"],
    });
  });

  it("writes summary.json when a cell of the current version finishes, matches experiment.results, and answers an older version without overwriting summary.json", async () => {
    const env = fakeClaudeSummaryEnv();
    const { repo, startSha } = cellFixtures.createSubjectRepo(scratches);
    const { dir, client } = await cellFixtures.openExperimentStudio(cellFixtures.cellCollectionFiles(), env.runEnv, scratches);
    const summaryFile = join(dir, "experiments", "alpha", "summary.json");

    cellFixtures.writeExperimentSetup(dir, "alpha", cellFixtures.experimentSpec(repo, startSha, { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }] }));
    const first = await runAndCompare(client, summaryFile, "claude-haiku-5-5", "run-1");
    const second = await runAndCompare(client, summaryFile, "claude-sonnet-5-5", "run-2");
    const olderImplicit = await readOlderWithoutOverwrite(client, dir, summaryFile);
    const third = await cellFixtures.runCellAndWait(client, "alpha", "claude-haiku-5-5", "run-3");
    const newVersion = String((third.cell.fingerprint as Record<string, unknown>).station_version);
    const diskAfterNew = JSON.parse(readFileSync(summaryFile, "utf8")) as Record<string, unknown>;
    const olderExplicit = await readExplicitOlderWithoutOverwrite(client, summaryFile, first.version);

    expect({
      firstExists: first.exists,
      firstDisk: first.disk,
      secondDisk: second.disk,
      secondVersion: second.version,
      secondArmCount: (second.disk.arms as unknown[]).length,
      olderImplicitSummary: olderImplicit.summary,
      olderImplicitUnchanged: olderImplicit.unchanged,
      newVersionChanged: newVersion !== first.version && second.version === first.version,
      diskAfterNewVersion: diskAfterNew.version,
      olderExplicitSummary: olderExplicit.summary,
      olderExplicitUnchanged: olderExplicit.unchanged,
    }).toEqual({
      firstExists: true,
      firstDisk: first.fromResults,
      secondDisk: second.fromResults,
      secondVersion: first.version,
      secondArmCount: 2,
      olderImplicitSummary: second.disk,
      olderImplicitUnchanged: true,
      newVersionChanged: true,
      diskAfterNewVersion: newVersion,
      olderExplicitSummary: second.disk,
      olderExplicitUnchanged: true,
    });
  });
});

async function runAndCompare(client: Client, summaryFile: string, arm: string, reqId: string) {
  const ran = await cellFixtures.runCellAndWait(client, "alpha", arm, reqId);
  const exists = existsSync(summaryFile);
  const disk = JSON.parse(readFileSync(summaryFile, "utf8")) as Record<string, unknown>;
  const results = await fetchResults(client, `res-${reqId}`);

  return {
    version: String((ran.cell.fingerprint as Record<string, unknown>).station_version),
    exists,
    disk,
    fromResults: results.summary,
  };
}

async function readOlderWithoutOverwrite(client: Client, dir: string, summaryFile: string) {
  writeFileSync(
    join(dir, "flow", "agents", "worker.md"),
    agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(cellFixtures.NEWLINE)),
  );
  await cellFixtures.sendRequest(client, { id: "col-v2", type: "collection.read" });
  const before = readFileSync(summaryFile, "utf8");
  const results = await fetchResults(client, "res-older-default");
  const unchanged = readFileSync(summaryFile, "utf8") === before;

  return { summary: results.summary, unchanged };
}

async function readExplicitOlderWithoutOverwrite(client: Client, summaryFile: string, version: string) {
  const before = readFileSync(summaryFile, "utf8");
  const results = await fetchResults(client, "res-older-explicit", version);
  const unchanged = readFileSync(summaryFile, "utf8") === before;

  return { summary: results.summary, unchanged };
}

async function fetchResults(client: Client, id: string, version?: string): Promise<Record<string, unknown>> {
  const reply = await cellFixtures.sendRequest(client, { id, type: "experiment.results", experiment_id: "alpha", ...(version ? { version } : {}) });

  if (reply.type === "result") return reply.result as Record<string, unknown>;
  throw new Error(`experiment.results refused: ${String(reply.reason)}`);
}

async function cleanupStudios() {
  await closeStartedStudios();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
}
