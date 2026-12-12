import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentMarkdown } from "./collection-view.fixtures.js";
import {
  CELL_LINE_YAML,
  NEWLINE,
  cellCollectionFiles,
  collectCellArtifacts,
  createSubjectRepo,
  experimentSpec,
  isolatedCellEnv,
  openExperimentStudio,
  packHashOf,
  runCellAndWait,
  sendRequest,
  writeExperimentSetup,
} from "./experiment-run-cell.fixtures.js";
import type { ExperimentResults } from "../protocol.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const scratches: string[] = [];

afterEach(async () => {
  await closeStartedStudios();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

async function setupOkStudio() {
  const env = isolatedCellEnv(scratches, okClaudeScript());
  const { repo, startSha } = createSubjectRepo(scratches);
  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

  return { env, repo, startSha, dir, client };
}

function okClaudeScript(): string {
  const okLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });

  return ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `printf '%s%s' '${okLine}' '${NEWLINE}'`, ""].join(NEWLINE);
}

interface RefusalContext {
  client: Client;
  dir: string;
  repo: string;
  startSha: string;
  cacheDir: string;
  plainFolder: string;
}

async function testDuplicateAndBadCell(context: RefusalContext) {
  writeExperimentSetup(context.dir, "alpha", experimentSpec(context.repo, context.startSha));
  const initial = await runCellAndWait(context.client, "alpha", "claude-haiku-5-5", "g1");
  const version = String((initial.cell.fingerprint as Record<string, unknown>).station_version);
  const cellFile = join(context.dir, "experiments", "alpha", "cells", version, "t-1", "claude-haiku-5-5", "rep-1", "cell.json");
  const cellBytesBefore = readFileSync(cellFile, "utf8");
  const duplicateReply = await sendRequest(context.client, { id: "d1", ...runCellPayload("alpha", 1) });
  const badCellReply = await sendRequest(context.client, { id: "d2", ...runCellPayload("alpha", 2) });

  return { duplicateReply, badCellReply, cellBytesUnchanged: readFileSync(cellFile, "utf8") === cellBytesBefore };
}

async function testFolderAndRepoRefusals(context: RefusalContext) {
  writeExperimentSetup(context.dir, "escaping", experimentSpec(context.repo, context.startSha, { tasks: [{ id: "t-1", start_sha: context.startSha, needs: { ticket: { file: "../secret.md" }, repo: { git: "subject" }, note: { value: "hello" } } }] }));
  const escapingReply = await sendRequest(context.client, { id: "d3", ...runCellPayload("escaping") });

  mkdirSync(context.plainFolder);
  writeExperimentSetup(context.dir, "plain", experimentSpec(context.plainFolder, context.startSha));
  const plainRepoReply = await sendRequest(context.client, { id: "d4", ...runCellPayload("plain") });

  return { escapingReply, plainRepoType: plainRepoReply.type };
}

async function runGuardedAndSetupFailure(context: RefusalContext) {
  return { ...(await testSetupFailure(context)), ...(await testGuardedFolder(context)) };
}

async function testSetupFailure(context: RefusalContext) {
  writeExperimentSetup(context.dir, "bad-setup", experimentSpec(context.repo, context.startSha, { subject: { repo: context.repo, setup: "echo boom setup error && exit 1", checks: [] } }));
  const setupFailureReply = await sendRequest(context.client, { id: "d5", ...runCellPayload("bad-setup") });
  const preparedFolderLeft = existsSync(join(context.cacheDir, "floor-studio", "cells", packHashOf(context.dir), "bad-setup", "prepared", `t-1-${context.startSha}`));

  return { setupFailureReply, preparedFolderLeft };
}

async function testGuardedFolder(context: RefusalContext) {
  const agentsAbove = join(context.cacheDir, "AGENTS.md");

  writeFileSync(agentsAbove, "do not read");
  writeExperimentSetup(context.dir, "guarded", experimentSpec(context.repo, context.startSha));
  const guardedReply = await sendRequest(context.client, { id: "d6", ...runCellPayload("guarded") });
  const guardedCheckoutLeft = existsSync(join(context.cacheDir, "floor-studio", "cells", packHashOf(context.dir), "guarded"));

  rmSync(agentsAbove, { force: true });

  return { guardedReply, guardedCheckoutLeft, agentsAbove };
}

function runCellPayload(experimentId: string, replicate = 1) {
  return { type: "experiment.run_cell", experiment_id: experimentId, task: "t-1", arm: "claude-haiku-5-5", replicate, permission: "acceptEdits" };
}

async function versionAfterEdit(client: Client, dir: string, edit: { reqId: string; file: string; text: string }): Promise<string> {
  writeFileSync(join(dir, edit.file), edit.text);
  await sendRequest(client, { id: `read-${edit.reqId}`, type: "collection.read" });
  const run = await runCellAndWait(client, "versions", "claude-haiku-5-5", edit.reqId);

  return String((run.cell.fingerprint as Record<string, unknown>).station_version);
}

async function runOtherNodeAndPromptVersions(client: Client, dir: string) {
  const baselineVersion = String(((await runCellAndWait(client, "versions", "claude-haiku-5-5", "v0")).cell.fingerprint as Record<string, unknown>).station_version);
  const afterOther = await checkOtherNodeKeepsCells(client, dir);

  writeFileSync(join(dir, "flow/agents/worker.md"), agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)));
  await sendRequest(client, { id: "read-prompt", type: "collection.read" });
  const cellsAfterPrompt = await currentCells(client, "c-prompt");
  const promptVersion = String(((await runCellAndWait(client, "versions", "claude-haiku-5-5", "v1")).cell.fingerprint as Record<string, unknown>).station_version);

  return { baselineVersion, promptVersion, cellsAfterOtherNodeCount: afterOther.length, cellsAfterPromptCount: cellsAfterPrompt.length };
}

async function currentCells(client: Client, id: string): Promise<unknown[]> {
  const { current, shown, cells } = (await sendRequest(client, { id, type: "experiment.results", experiment_id: "versions" })).result as ExperimentResults;

  return shown === current ? cells : [];
}

async function checkOtherNodeKeepsCells(client: Client, dir: string): Promise<unknown[]> {
  writeFileSync(join(dir, "flow/agents/polisher.md"), agentMarkdown("Polish {draft} twice.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)));
  await sendRequest(client, { id: "read-other", type: "collection.read" });

  return currentCells(client, "c-other");
}

describe("experiment.run_cell and station version", () => {
  it("runs one cell on an isolated pinned checkout, caches setup per task, writes cell.json and transcript.jsonl, and leaves the subject repository and agent file untouched", async () => {
    const assistantTurn = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Working." }] } });
    const haikuResult = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
    const sonnetResult = JSON.stringify({
      type: "result",
      result: ["Not fixed.", "LORE_NODE_RESULT: failed"].join(NEWLINE),
      total_cost_usd: 0.05,
      num_turns: 2,
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    const env = isolatedCellEnv(scratches, "");
    const callsLog = join(env.scratch, "calls.log");
    const setupCounter = join(env.scratch, "setup-count");

    writeFileSync(
      join(env.scratch, "bin", "claude"),
      [
        "#!/bin/sh",
        'if [ "$1" = "--version" ]; then echo "2.1.0 (Claude Code)"; exit 0; fi',
        `printf '%s%s' "$*" '${NEWLINE}' >> '${callsLog}'`,
        'if [ ! -f repo/.setup-ok ]; then echo "missing setup marker" >&2; exit 2; fi',
        `printf 'draft%s' '${NEWLINE}' > draft.md`,
        `case "$*" in *claude-haiku-5-5*) printf '%s%s' '${assistantTurn}' '${NEWLINE}'; printf '%s%s' '${haikuResult}' '${NEWLINE}' ;; *) printf '%s%s' '${sonnetResult}' '${NEWLINE}' ;; esac`,
        "",
      ].join(NEWLINE),
      { mode: 0o755 },
    );

    const { repo, startSha, laterSha } = createSubjectRepo(scratches);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(
      dir,
      "alpha",
      experimentSpec(repo, startSha, {
        subject: { repo, setup: `echo ran >> '${setupCounter}' && touch .setup-ok`, checks: [] },
        arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5", effort: "high" }],
      }),
    );

    const agentPath = join(dir, "flow/agents/worker.md");
    const agentBefore = readFileSync(agentPath);
    const first = await runCellAndWait(client, "alpha", "claude-haiku-5-5", "r1");
    const second = await runCellAndWait(client, "alpha", "claude-sonnet-5-5-high", "r2");
    const { cells } = (await sendRequest(client, { id: "r3", type: "experiment.results", experiment_id: "alpha" })).result as ExperimentResults;
    const artifacts = collectCellArtifacts({ dir, cacheDir: env.cacheDir, repo, laterSha, setupCounter, callsLog, assistantTurn, haikuResult, firstCell: first.cell });

    expect({
      firstStart: first.startReply,
      secondStart: second.startReply,
      firstPushExperiment: first.experimentId,
      secondPushCell: second.cell,
      cells,
      agentUnchanged: readFileSync(agentPath).equals(agentBefore),
      ...artifacts,
    }).toEqual({
      firstStart: { id: "r1", type: "result", result: { run: expect.any(String) } },
      secondStart: { id: "r2", type: "result", result: { run: expect.any(String) } },
      firstPushExperiment: "alpha",
      cellOnDisk: {
        task: "t-1",
        arm: "claude-haiku-5-5",
        replicate: 1,
        permission: "acceptEdits",
        state: "done",
        outcome: "success",
        produced: [{ name: "draft", found: true }],
        exit_code: 0,
        wall_ms: expect.any(Number),
        started_at: expect.any(String),
        fingerprint: {
          station_version: expect.stringMatching(/^[0-9a-f]{12}$/),
          prompt_sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
          model: "claude-haiku-5-5",
          cli_version: "2.1.0 (Claude Code)",
          start_sha: startSha,
        },
      },
      hasReason: false,
      hasCost: false,
      hasTurns: false,
      hasTokens: false,
      secondPushCell: expect.objectContaining({
        state: "done",
        outcome: "failed",
        cost_usd: 0.05,
        turns: 2,
        tokens: { input: 10, output: 5 },
        fingerprint: expect.objectContaining({ model: "claude-sonnet-5-5", effort: "high" }),
      }),
      cells: [first.cell, second.cell],
      setupRuns: 1,
      checkoutExists: true,
      runFolderExists: true,
      checkoutRefs: "refs/heads/task/t-1",
      checkoutRemotes: "",
      checkoutHead: startSha,
      checkoutHasLaterCommit: false,
      callsLog: expect.stringContaining("--model claude-haiku-5-5"),
      transcriptHasAssistant: true,
      transcriptHasResult: true,
      agentUnchanged: true,
      subjectHead: laterSha,
      subjectStatus: "",
    });
  });

  it("records state error with reason and no outcome when the agent exits non-zero, reports is_error: true, or states no outcome", async () => {
    const rateLimitLine = JSON.stringify({ type: "result", is_error: true, result: "rate limit" });
    const emptyOutcomeLine = JSON.stringify({ type: "result", result: "finished without marker" });
    const script = [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
      'case "$*" in',
      '  *claude-haiku-5-5*) echo "Please run /login" >&2; exit 1 ;;',
      `  *claude-sonnet-5-5*) printf '%s%s' '${rateLimitLine}' '${NEWLINE}'; exit 0 ;;`,
      `  *) printf '%s%s' '${emptyOutcomeLine}' '${NEWLINE}'; exit 0 ;;`,
      "esac",
      "",
    ].join(NEWLINE);
    const env = isolatedCellEnv(scratches, script);
    const { repo, startSha } = createSubjectRepo(scratches);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(dir, "errors", experimentSpec(repo, startSha, { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }, { model: "claude-opus-5-5" }] }));
    const loginCell = (await runCellAndWait(client, "errors", "claude-haiku-5-5", "e1")).cell;
    const rateLimitCell = (await runCellAndWait(client, "errors", "claude-sonnet-5-5", "e2")).cell;
    const missingOutcomeCell = (await runCellAndWait(client, "errors", "claude-opus-5-5", "e3")).cell;

    expect({
      loginCell: { state: loginCell.state, reason: loginCell.reason, exit_code: loginCell.exit_code, hasOutcome: "outcome" in loginCell },
      rateLimitCell: { state: rateLimitCell.state, reason: rateLimitCell.reason, hasOutcome: "outcome" in rateLimitCell },
      missingOutcomeCell: { state: missingOutcomeCell.state, hasOutcome: "outcome" in missingOutcomeCell },
    }).toEqual({
      loginCell: { state: "error", reason: "Please run /login", exit_code: 1, hasOutcome: false },
      rateLimitCell: { state: "error", reason: "rate limit", hasOutcome: false },
      missingOutcomeCell: { state: "error", hasOutcome: false },
    });
  });

  it("refuses duplicate runs, unknown cells, escaping needs, non-git subject repos, instruction files above cells, and failing setup", async () => {
    const { env, repo, startSha, dir, client } = await setupOkStudio();
    const context: RefusalContext = { client, dir, repo, startSha, cacheDir: env.cacheDir, plainFolder: join(env.scratch, "plain-folder") };
    const cellCheck = await testDuplicateAndBadCell(context);
    const needAndRepoCheck = await testFolderAndRepoRefusals(context);
    const { setupFailureReply, preparedFolderLeft, guardedReply, guardedCheckoutLeft, agentsAbove } = await runGuardedAndSetupFailure(context);

    expect({ ...cellCheck, ...needAndRepoCheck, setupFailureReply, preparedFolderLeft, guardedReply, guardedCheckoutLeft }).toEqual({
      duplicateReply: { id: "d1", type: "refused", reason: expect.stringContaining("t-1/claude-haiku-5-5/rep-1 already has a result") },
      cellBytesUnchanged: true,
      badCellReply: { id: "d2", type: "refused", reason: expect.stringContaining("t-1/claude-haiku-5-5/rep-2 is not a cell of alpha") },
      escapingReply: { id: "d3", type: "refused", reason: expect.stringContaining("task t-1 need ticket leaves the experiment folder") },
      plainRepoType: "refused",
      setupFailureReply: { id: "d5", type: "refused", reason: expect.stringContaining("setup failed:") },
      preparedFolderLeft: false,
      guardedReply: { id: "d6", type: "refused", reason: expect.stringContaining(`${agentsAbove} sits above the cells folder, and the agent would read it`) },
      guardedCheckoutLeft: false,
    });
  });

  it("changes station_version when the station prompt, setting, extra, needs, produces, or outcomes change, and keeps it when another node changes", async () => {
    const { repo, startSha, dir, client } = await setupOkStudio();

    writeExperimentSetup(dir, "versions", experimentSpec(repo, startSha));
    const needsYaml = CELL_LINE_YAML.replace(`      - name: note${NEWLINE}        kind: value`, `      - name: note${NEWLINE}        kind: value${NEWLINE}      - name: extraHint${NEWLINE}        kind: value${NEWLINE}        optional: true`);
    const initial = await runOtherNodeAndPromptVersions(client, dir);
    const allVersions = [
      initial.baselineVersion,
      initial.promptVersion,
      await versionAfterEdit(client, dir, { reqId: "v2", file: "flow/agents/worker.md", text: agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", "timeout_minutes: 5", ""].join(NEWLINE)) }),
      await versionAfterEdit(client, dir, { reqId: "v3", file: "flow/agents/worker.extra.md", text: `Updated extra.${NEWLINE}` }),
      await versionAfterEdit(client, dir, { reqId: "v4", file: "flow/assembly-line.yaml", text: needsYaml }),
      await versionAfterEdit(client, dir, { reqId: "v5", file: "flow/assembly-line.yaml", text: needsYaml.replace("path: draft.md", "path: out.md") }),
      await versionAfterEdit(client, dir, { reqId: "v6", file: "flow/assembly-line.yaml", text: needsYaml.replace("path: draft.md", "path: out.md").replace("outcomes: [success, failed]", "outcomes: [success, failed, blocked]") }),
    ];

    expect({ cellsAfterOtherNodeCount: initial.cellsAfterOtherNodeCount, cellsAfterPromptCount: initial.cellsAfterPromptCount, uniqueVersions: new Set(allVersions).size }).toEqual({
      cellsAfterOtherNodeCount: 1,
      cellsAfterPromptCount: 0,
      uniqueVersions: 7,
    });
  });
});
