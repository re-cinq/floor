import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentMarkdown } from "./collection-view.fixtures.js";
import {
  CELL_LINE_YAML,
  NEWLINE,
  cellCollectionFiles,
  createSubjectRepo,
  experimentSpec,
  isolatedCellEnv,
  openExperimentStudio,
  runCellAndWait,
  sendRequest,
  writeExperimentSetup,
} from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const scratches: string[] = [];

afterEach(async () => {
  await cleanup();
});

async function cleanup() {
  await closeStartedStudios();
  vi.unstubAllEnvs();
  scratches.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
}

async function setupStudioWithExperiment(arms: { model: string }[] = [{ model: "claude-haiku-5-5" }]) {
  const env = isolatedCellEnv(scratches, claudeScript());
  const { repo, startSha } = createSubjectRepo(scratches);
  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

  writeExperimentSetup(dir, "alpha", experimentSpec(repo, startSha, { arms }));

  return { dir, client };
}

function claudeScript(): string {
  const result = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });

  return `#!/bin/sh${NEWLINE}if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi${NEWLINE}printf '%s%s' '${result}' '${NEWLINE}'${NEWLINE}`;
}

async function readResults(client: Client, reqId: string, version?: string): Promise<Record<string, unknown>> {
  const reply = await sendRequest(client, { id: reqId, type: "experiment.results", experiment_id: "alpha", ...(version ? { version } : {}) });

  if (reply.type !== "result") throw new Error(`experiment.results refused: ${String(reply.reason)}`);

  return reply.result as Record<string, unknown>;
}

async function listAlphaEntry(client: Client, reqId: string): Promise<Record<string, unknown>> {
  const reply = await sendRequest(client, { id: reqId, type: "experiment.list" });

  if (reply.type !== "result") throw new Error(`experiment.list refused: ${String(reply.reason)}`);

  return (reply.result as Record<string, unknown>[]).find((entry) => entry.id === "alpha") as Record<string, unknown>;
}

async function runBaselineAndOtherEdits(client: Client, dir: string) {
  const firstRun = await runCellAndWait(client, "alpha", "claude-haiku-5-5", "run-1");
  const baselineVersion = String((firstRun.cell.fingerprint as Record<string, unknown>).station_version);
  const resultsCurrent = await readResults(client, "res-0");
  const listCurrent = await listAlphaEntry(client, "list-1");

  const resultsAfterOther = await editAndReadVersion(client, dir, {
    reqId: "other",
    file: "flow/agents/polisher.md",
    text: agentMarkdown("Polish {draft} twice.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)),
  });

  return {
    cell: firstRun.cell,
    baselineVersion,
    resultsCurrent,
    listCurrent,
    afterOtherSameVersion: resultsAfterOther.current === baselineVersion && resultsAfterOther.shown === baselineVersion,
    listAfterOther: await listAlphaEntry(client, "list-other"),
  };
}

async function runEditsAndRemoveLine(client: Client, dir: string) {
  const resultsAfterPrompt = await editAndReadVersion(client, dir, {
    reqId: "prompt",
    file: "flow/agents/worker.md",
    text: agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)),
  });
  const listAfterPrompt = await listAlphaEntry(client, "list-prompt");
  const editResults = [resultsAfterPrompt, ...(await collectStationEditVersions(client, dir))];

  rmSync(join(dir, "flow"), { recursive: true, force: true });
  await sendRequest(client, { id: "col-removed", type: "collection.read" });

  return { listAfterPrompt, editResults, resultsAfterRemoval: await readResults(client, "res-removed") };
}

async function collectStationEditVersions(client: Client, dir: string) {
  const needsYaml = CELL_LINE_YAML.replace(
    `      - name: note${NEWLINE}        kind: value`,
    `      - name: note${NEWLINE}        kind: value${NEWLINE}      - name: extraHint${NEWLINE}        kind: value${NEWLINE}        optional: true`,
  );

  return [
    await editAndReadVersion(client, dir, {
      reqId: "setting",
      file: "flow/agents/worker.md",
      text: agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", "timeout_minutes: 5", ""].join(NEWLINE)),
    }),
    await editAndReadVersion(client, dir, { reqId: "extra", file: "flow/agents/worker.extra.md", text: `Updated extra.${NEWLINE}` }),
    await editAndReadVersion(client, dir, { reqId: "needs", file: "flow/assembly-line.yaml", text: needsYaml }),
    await editAndReadVersion(client, dir, { reqId: "produces", file: "flow/assembly-line.yaml", text: needsYaml.replace("path: draft.md", "path: out.md") }),
    await editAndReadVersion(client, dir, {
      reqId: "outcomes",
      file: "flow/assembly-line.yaml",
      text: needsYaml.replace("path: draft.md", "path: out.md").replace("outcomes: [success, failed]", "outcomes: [success, failed, blocked]"),
    }),
  ];
}

async function editAndReadVersion(client: Client, dir: string, edit: { reqId: string; file: string; text: string }) {
  writeFileSync(join(dir, edit.file), edit.text);
  await sendRequest(client, { id: `col-${edit.reqId}`, type: "collection.read" });

  return readResults(client, edit.reqId);
}

describe("experiment.results and experiment.list station state", () => {
  it("tracks current and shown versions across station edits, unrelated edits, and a removed line, and updates experiment.list state", async () => {
    const { dir, client } = await setupStudioWithExperiment();
    const hasStateBeforeCells = "state" in (await listAlphaEntry(client, "list-0"));
    const initial = await runBaselineAndOtherEdits(client, dir);
    const { listAfterPrompt, editResults, resultsAfterRemoval } = await runEditsAndRemoveLine(client, dir);
    const { baselineVersion, cell } = initial;

    expect({
      hasStateBeforeCells,
      resultsCurrent: initial.resultsCurrent,
      listCurrent: initial.listCurrent,
      afterOtherSameVersion: initial.afterOtherSameVersion,
      listAfterOther: initial.listAfterOther,
      listAfterPrompt,
      shownStaysBaseline: editResults.every((entry) => entry.shown === baselineVersion),
      uniqueVersions: new Set([baselineVersion, ...editResults.map((entry) => String(entry.current))]).size,
      resultsAfterRemoval,
    }).toEqual({
      hasStateBeforeCells: false,
      resultsCurrent: {
        current: baselineVersion,
        shown: baselineVersion,
        versions: [{ version: baselineVersion, cells: 1, latest_at: cell.started_at }],
        cells: [cell],
        judge_cost_usd: 0,
        summary: expect.any(Object),
      },
      listCurrent: { id: "alpha", line: "flow", station: "work", latest_at: cell.started_at, best_arm: cell.arm, state: "current" },
      afterOtherSameVersion: true,
      listAfterOther: { id: "alpha", line: "flow", station: "work", latest_at: cell.started_at, best_arm: cell.arm, state: "current" },
      listAfterPrompt: { id: "alpha", line: "flow", station: "work", latest_at: cell.started_at, state: "older" },
      shownStaysBaseline: true,
      uniqueVersions: 7,
      resultsAfterRemoval: {
        current: "",
        shown: baselineVersion,
        versions: [{ version: baselineVersion, cells: 1, latest_at: cell.started_at }],
        cells: [cell],
        judge_cost_usd: 0,
        summary: expect.any(Object),
      },
    });
  });

  it("lists versions newest first, returns only the requested version's cells in plan order, and refuses an unknown version", async () => {
    const { dir, client } = await setupStudioWithExperiment([{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }, { model: "claude-opus-5-5" }]);
    const firstBatch = await runFirstBatch(client);

    writeFileSync(join(dir, "flow/agents/worker.md"), agentMarkdown("Work twice on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)));
    await sendRequest(client, { id: "col-v2", type: "collection.read" });

    const secondBatch = await runSecondBatch(client);
    const latestResults = await readResults(client, "res-latest");
    const olderResults = await readResults(client, "res-older", firstBatch.version);
    const unknownReply = await sendRequest(client, { id: "res-unknown", type: "experiment.results", experiment_id: "alpha", version: "no-such-version" });
    const versions = [
      { version: secondBatch.version, cells: 3, latest_at: secondBatch.latestAt },
      { version: firstBatch.version, cells: 2, latest_at: firstBatch.latestAt },
    ];

    expect({ latestResults, olderResults, unknownReply }).toEqual({
      latestResults: { current: secondBatch.version, shown: secondBatch.version, versions, cells: secondBatch.cells, judge_cost_usd: 0, summary: expect.any(Object) },
      olderResults: { current: secondBatch.version, shown: firstBatch.version, versions, cells: firstBatch.cells, judge_cost_usd: 0, summary: expect.any(Object) },
      unknownReply: { id: "res-unknown", type: "refused", reason: "alpha has no results for version no-such-version" },
    });
  });

  it("answers empty versions when no cells exist and skips an unreadable cell.json beside valid ones", async () => {
    const { dir, client } = await setupStudioWithExperiment([{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }, { model: "claude-opus-5-5" }]);
    const emptyResults = await readResults(client, "res-empty");
    const { haiku, sonnet, version } = await runTwoGoodCells(client);
    const brokenFolder = join(dir, "experiments", "alpha", "cells", version, "t-1", "claude-opus-5-5", "rep-1");

    mkdirSync(brokenFolder, { recursive: true });
    writeFileSync(join(brokenFolder, "cell.json"), "{broken json");
    const withBroken = await readResults(client, "res-broken");

    expect({ emptyResults, withBroken }).toEqual({
      emptyResults: {
        current: expect.stringMatching(/^[0-9a-f]{12}$/),
        shown: expect.stringMatching(/^[0-9a-f]{12}$/),
        versions: [],
        cells: [],
        judge_cost_usd: 0,
        summary: expect.any(Object),
      },
      withBroken: {
        current: version,
        shown: version,
        versions: [{ version, cells: 2, latest_at: sonnet.cell.started_at }],
        cells: [haiku.cell, sonnet.cell],
        judge_cost_usd: 0,
        summary: expect.any(Object),
      },
    });
  });
});

async function runFirstBatch(client: Client) {
  const sonnet = await runCellAndWait(client, "alpha", "claude-sonnet-5-5", "v1-sonnet");
  const haiku = await runCellAndWait(client, "alpha", "claude-haiku-5-5", "v1-haiku");
  const version = String((haiku.cell.fingerprint as Record<string, unknown>).station_version);

  return { version, latestAt: haiku.cell.started_at, cells: [haiku.cell, sonnet.cell] };
}

async function runSecondBatch(client: Client) {
  const haiku = await runCellAndWait(client, "alpha", "claude-haiku-5-5", "v2-haiku");
  const sonnet = await runCellAndWait(client, "alpha", "claude-sonnet-5-5", "v2-sonnet");
  const opus = await runCellAndWait(client, "alpha", "claude-opus-5-5", "v2-opus");
  const version = String((opus.cell.fingerprint as Record<string, unknown>).station_version);

  return { version, latestAt: opus.cell.started_at, cells: [haiku.cell, sonnet.cell, opus.cell] };
}

async function runTwoGoodCells(client: Client) {
  const haiku = await runCellAndWait(client, "alpha", "claude-haiku-5-5", "good-1");
  const sonnet = await runCellAndWait(client, "alpha", "claude-sonnet-5-5", "good-2");
  const version = String((haiku.cell.fingerprint as Record<string, unknown>).station_version);

  return { haiku, sonnet, version };
}
