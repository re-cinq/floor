import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentMarkdown } from "./collection-view.fixtures.js";
import {
  NEWLINE,
  cellCollectionFiles,
  createSubjectRepo,
  isolatedCellEnv,
  openExperimentStudio,
  sendRequest,
} from "./experiment-run-cell.fixtures.js";
import {
  cellFilesUnder,
  countCellsInState,
  progressSchema,
  startAndWaitProgress,
  startAndWaitUntil,
  writeTwoTaskExperiment,
} from "./experiment-run.fixtures.js";
import { closeStartedStudios, openClient, startedStudio, type Client } from "./studio.fixtures.js";

const tempFolders: string[] = [];
const EIGHT_CELL_OVERRIDES = { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }], replicates: 2, parallel: 1, budget_usd: 10 };

afterEach(async () => {
  await closeStartedStudios();
  vi.unstubAllEnvs();
  for (const folder of tempFolders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function writePauseOnFourthClaude(binPath: string, countFile: string, pidFile: string, okLine: string): void {
  writeFileSync(
    binPath,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
      `COUNT=$(cat "${countFile}" 2>/dev/null || echo 0)`,
      "COUNT=$((COUNT + 1))",
      `echo "$COUNT" > "${countFile}"`,
      'if [ "$COUNT" -ge 4 ]; then',
      `  echo $$ > "${pidFile}"`,
      "  exec sleep 30",
      "fi",
      `printf '%s%s' '${okLine}' '${NEWLINE}'`,
      "",
    ].join(NEWLINE),
    { mode: 0o755 },
  );
}

function writeFailOnceClaude(binPath: string, failOnce: string, agentLog: string, okLine: string): void {
  writeFileSync(
    binPath,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
      `echo invoked >> "${agentLog}"`,
      `if [ -f "${failOnce}" ]; then`,
      `  rm -f "${failOnce}"`,
      '  echo "rate limit" >&2',
      "  exit 1",
      "fi",
      `printf '%s%s' '${okLine}' '${NEWLINE}'`,
      "",
    ].join(NEWLINE),
    { mode: 0o755 },
  );
}

async function runUntilFourthAndCancel(client: Client, dir: string, pidFile: string) {
  const cancelWhenIdle = await sendRequest(client, { id: "cancel-idle", type: "experiment.cancel", experiment_id: "alpha" });
  const runningState = await startAndWaitForFourthCell(client, dir, pidFile);

  return { cancelWhenIdle, ...runningState };
}

async function startAndWaitForFourthCell(client: Client, dir: string, pidFile: string) {
  await startAndWaitUntil(
    client,
    { id: "start-1", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" },
    (progress) => countCellsInState(progress, "done") === 3 && countCellsInState(progress, "running") === 1,
    "alpha",
  );
  await vi.waitUntil(() => existsSync(pidFile), { timeout: 3000 });
  const secondStart = await sendRequest(client, { id: "start-2", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" });
  const cancelReply = await sendRequest(client, { id: "cancel-run", type: "experiment.cancel", experiment_id: "alpha" });
  const pidAliveAfterCancel = isPidAlive(Number(readFileSync(pidFile, "utf8").trim()));
  const afterCancel = progressSchema.parse((await sendRequest(client, { id: "prog-cancel", type: "experiment.progress", experiment_id: "alpha" })).result);

  return {
    secondStart,
    cancelReply,
    pidAliveAfterCancel,
    afterCancelState: afterCancel.state,
    afterCancelDone: countCellsInState(afterCancel, "done"),
    afterCancelWaiting: countCellsInState(afterCancel, "waiting"),
    filesAfterCancelCount: cellFilesUnder(join(dir, "experiments", "alpha", "cells")).length,
  };
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

async function reopenAndResume(dir: string, runEnv: Record<string, string>) {
  const reopenedStudio = await startedStudio({ dir, origins: [], runEnv });
  const reopenedClient = await openClient(reopenedStudio.url, { token: reopenedStudio.token });

  await reopenedClient.next();
  const afterReopen = progressSchema.parse((await sendRequest(reopenedClient, { id: "prog-reopen", type: "experiment.progress", experiment_id: "alpha" })).result);
  const { reply: resumeReply, final: afterResume } = await startAndWaitProgress(reopenedClient, { id: "start-resume", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" });

  return {
    afterReopenState: afterReopen.state,
    afterReopenDone: countCellsInState(afterReopen, "done"),
    afterReopenWaiting: countCellsInState(afterReopen, "waiting"),
    resumeReply: resumeReply.result,
    afterResumeState: afterResume.state,
    afterResumeDone: countCellsInState(afterResume, "done"),
  };
}

async function runWithErrorAndRerun(client: Client) {
  const { final: firstRun } = await startAndWaitProgress(client, { id: "s1", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" });
  const plainAfterError = await sendRequest(client, { id: "s-plain", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" });
  const { reply: rerunReply, final: afterRerun } = await startAndWaitProgress(client, { id: "s-rerun", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits", rerun_errors: true });

  return {
    firstRunErrors: countCellsInState(firstRun, "error"),
    firstRunDone: countCellsInState(firstRun, "done"),
    plainAfterError,
    rerunReply: rerunReply.result,
    afterRerunDone: countCellsInState(afterRerun, "done"),
    versionOne: afterRerun.version,
  };
}

async function editPromptAndRerunVersion(client: Client, dir: string, versionOne: string) {
  const v1Dir = join(dir, "experiments", "alpha", "cells", versionOne);
  const v1Snapshots = Object.fromEntries(cellFilesUnder(v1Dir).map((file) => [file, readFileSync(file, "utf8")]));

  writeFileSync(join(dir, "flow", "agents", "worker.md"), agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)));
  await sendRequest(client, { id: "col-refresh", type: "collection.read" });
  const afterPromptProgress = progressSchema.parse((await sendRequest(client, { id: "prog-v2", type: "experiment.progress", experiment_id: "alpha" })).result);
  const { reply: v2Reply, final: v2Final } = await startAndWaitProgress(client, { id: "s-v2", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" });

  return {
    versionChanged: afterPromptProgress.version !== versionOne,
    v2InitialState: afterPromptProgress.state,
    v2InitialWaiting: countCellsInState(afterPromptProgress, "waiting"),
    v2Reply: v2Reply.result,
    v2Done: countCellsInState(v2Final, "done"),
    v1StillIdentical: Object.entries(v1Snapshots).every(([file, content]) => readFileSync(file, "utf8") === content),
  };
}

describe("experiment run cancel, restart recovery, rerun errors, and version isolation", () => {
  it("cancels running agents without writing cell.json, refuses invalid start/cancel states, and resumes after studio restart", async () => {
    const env = isolatedCellEnv(tempFolders, "");
    const { repo, startSha } = createSubjectRepo(tempFolders);
    const pidFile = join(env.scratch, "running.pid");
    const okLine = JSON.stringify({ type: "result", total_cost_usd: 0.25, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
    const claudeBin = join(env.scratch, "bin", "claude");

    writePauseOnFourthClaude(claudeBin, join(env.scratch, "invocations"), pidFile, okLine);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, tempFolders);

    writeTwoTaskExperiment({ repo, startSha, dir, id: "alpha", overrides: EIGHT_CELL_OVERRIDES });
    const cancelled = await runUntilFourthAndCancel(client, dir, pidFile);

    await closeStartedStudios();
    writeFileSync(claudeBin, ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `printf '%s%s' '${okLine}' '${NEWLINE}'`, ""].join(NEWLINE), { mode: 0o755 });
    const resumed = await reopenAndResume(dir, env.runEnv);

    expect({ ...cancelled, ...resumed }).toEqual({
      cancelWhenIdle: { id: "cancel-idle", type: "refused", reason: "alpha is not running" },
      secondStart: { id: "start-2", type: "refused", reason: "alpha is already running" },
      cancelReply: { id: "cancel-run", type: "result", result: { cancelled: "alpha" } },
      pidAliveAfterCancel: false,
      afterCancelState: "cancelled",
      afterCancelDone: 3,
      afterCancelWaiting: 5,
      filesAfterCancelCount: 3,
      afterReopenState: "idle",
      afterReopenDone: 3,
      afterReopenWaiting: 5,
      resumeReply: { started: "alpha", cells: 5 },
      afterResumeState: "finished",
      afterResumeDone: 8,
    });
  });

  it("reruns only errors with rerun_errors, isolates new station versions, and refuses failing setup before any agent runs", async () => {
    const env = isolatedCellEnv(tempFolders, "");
    const failOnce = join(env.scratch, "fail-once");
    const agentLog = join(env.scratch, "agent-ran.log");
    const okLine = JSON.stringify({ type: "result", total_cost_usd: 0.1, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });

    writeFileSync(failOnce, "1");
    writeFailOnceClaude(join(env.scratch, "bin", "claude"), failOnce, agentLog, okLine);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, tempFolders);
    const { repo, startSha } = createSubjectRepo(tempFolders);

    writeTwoTaskExperiment({ repo, startSha, dir, id: "alpha", overrides: EIGHT_CELL_OVERRIDES });
    const rerun = await runWithErrorAndRerun(client);
    const versioned = await editPromptAndRerunVersion(client, dir, rerun.versionOne);

    rmSync(agentLog, { force: true });
    writeTwoTaskExperiment({ repo, startSha, dir, id: "broken-setup", overrides: { subject: { repo, setup: "echo setup-boom; exit 1", checks: [] }, arms: [{ model: "claude-haiku-5-5" }], replicates: 1, parallel: 1, budget_usd: 10 } });
    const brokenReply = await sendRequest(client, { id: "s-broken", type: "experiment.start", experiment_id: "broken-setup", permission: "acceptEdits" });

    expect({
      firstRunErrors: rerun.firstRunErrors,
      firstRunDone: rerun.firstRunDone,
      plainAfterError: rerun.plainAfterError,
      rerunReply: rerun.rerunReply,
      afterRerunDone: rerun.afterRerunDone,
      ...versioned,
      brokenReply,
      agentRanOnBrokenSetup: existsSync(agentLog),
    }).toEqual({
      firstRunErrors: 1,
      firstRunDone: 7,
      plainAfterError: { id: "s-plain", type: "refused", reason: "alpha has nothing left to run" },
      rerunReply: { started: "alpha", cells: 1 },
      afterRerunDone: 8,
      versionChanged: true,
      v2InitialState: "idle",
      v2InitialWaiting: 8,
      v2Reply: { started: "alpha", cells: 8 },
      v2Done: 8,
      v1StillIdentical: true,
      brokenReply: { id: "s-broken", type: "refused", reason: expect.stringContaining("setup failed") },
      agentRanOnBrokenSetup: false,
    });
  });
});
