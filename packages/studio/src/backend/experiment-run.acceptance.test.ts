import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NEWLINE,
  cellCollectionFiles,
  createSubjectRepo,
  isolatedCellEnv,
  openExperimentStudio,
  sendRequest,
} from "./experiment-run-cell.fixtures.js";
import {
  countCellsInState,
  progressSchema,
  startAndWaitProgress,
  startAndWaitUntil,
  waitForProgress,
  writeTwoTaskExperiment,
  type Progress,
} from "./experiment-run.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const dirsToRemove: string[] = [];

afterEach(async () => {
  await closeStartedStudios();
  vi.unstubAllEnvs();
  for (const dir of dirsToRemove.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function claudeScriptForCosts(): string {
  const haikuFirst = JSON.stringify({ type: "result", total_cost_usd: 0.2, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const haikuSecond = JSON.stringify({ type: "result", total_cost_usd: 0.4, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const other = JSON.stringify({ type: "result", total_cost_usd: 0.1, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });

  return [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    'case "$*" in',
    "  *claude-haiku-5-5*)",
    '    COUNT_FILE="$(dirname "$0")/haiku-count"',
    '    COUNT=$(cat "$COUNT_FILE" 2>/dev/null || echo 0)',
    "    COUNT=$((COUNT + 1))",
    '    echo "$COUNT" > "$COUNT_FILE"',
    '    if [ $((COUNT % 2)) -eq 1 ]; then',
    `      printf '%s%s' '${haikuFirst}' '${NEWLINE}'`,
    "    else",
    `      printf '%s%s' '${haikuSecond}' '${NEWLINE}'`,
    "    fi ;;",
    `  *) printf '%s%s' '${other}' '${NEWLINE}' ;;`,
    "esac",
    "",
  ].join(NEWLINE);
}

async function testRunOrder(repo: string, startSha: string, dir: string, client: Client) {
  writeTwoTaskExperiment({
    repo,
    startSha,
    dir,
    id: "alpha",
    overrides: { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }], replicates: 2, parallel: 1, budget_usd: 10 },
  });
  const { reply, startOrder, final } = await startAndWaitProgress(client, { id: "start-alpha", type: "experiment.start", experiment_id: "alpha", permission: "acceptEdits" });
  const queried = await sendRequest(client, { id: "prog-alpha", type: "experiment.progress", experiment_id: "alpha" });

  return {
    startedReply: reply.result,
    firstFourReplicates: startOrder.slice(0, 4).map((name) => name.endsWith("rep-1")),
    lastFourReplicates: startOrder.slice(4).map((name) => name.endsWith("rep-2")),
    alphaState: final.state,
    alphaQueried: progressSchema.parse(queried.result).state,
  };
}

async function testPlanEstimates(repo: string, startSha: string, dir: string, client: Client) {
  writeTwoTaskExperiment({ repo, startSha, dir, id: "estimate-known", overrides: { arms: [{ model: "claude-haiku-5-5" }], replicates: 4, parallel: 1, budget_usd: 10 } });
  writeTwoTaskExperiment({ repo, startSha, dir, id: "estimate-mixed", overrides: { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-opus-5-5" }], replicates: 1, parallel: 1, budget_usd: 10 } });
  writeTwoTaskExperiment({ repo, startSha, dir, id: "estimate-none", overrides: { arms: [{ model: "claude-opus-5-5" }], replicates: 1, parallel: 1, budget_usd: 10 } });

  const knownEst = estimateOf(await sendRequest(client, { id: "plan-known", type: "experiment.plan", experiment_id: "estimate-known" }));
  const mixedEst = estimateOf(await sendRequest(client, { id: "plan-mixed", type: "experiment.plan", experiment_id: "estimate-mixed" }));
  const noneEst = estimateOf(await sendRequest(client, { id: "plan-none", type: "experiment.plan", experiment_id: "estimate-none" }));

  return {
    estimateKnownCost: Number(Number(knownEst.costUsd).toFixed(4)),
    estimateKnownMissing: knownEst.noEstimate,
    estimateMixedMissing: mixedEst.noEstimate,
    estimateNoneHasCost: "costUsd" in noneEst,
    estimateNoneMissing: noneEst.noEstimate,
  };
}

function estimateOf(reply: Record<string, unknown>): Record<string, unknown> {
  return (reply.result as Record<string, unknown>).estimate as Record<string, unknown>;
}

async function testVendorParallelism(repo: string, startSha: string) {
  const env = isolatedCellEnv(dirsToRemove, "");
  const activeDir = join(env.scratch, "active");
  const codexHome = join(env.scratch, "codex-home");
  const concLog = join(env.scratch, "concurrency.log");

  mkdirSync(activeDir);
  mkdirSync(codexHome);
  writeFileSync(join(codexHome, "auth.json"), "test-auth");
  vi.stubEnv("CODEX_HOME", codexHome);
  const gate = join(env.scratch, "release-wave");

  writeVendorBinaries(env.scratch, activeDir, concLog, gate);

  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, dirsToRemove);

  writeTwoTaskExperiment({
    repo,
    startSha,
    dir,
    id: "vendors",
    overrides: { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }, { model: "codex-mini" }], replicates: 1, parallel: 2, budget_usd: 10 },
  });
  const { frames } = await startAndWaitUntil(
    client,
    { id: "start-vendors", type: "experiment.start", experiment_id: "vendors", permission: "acceptEdits" },
    (progress) => countCellsInState(progress, "running") === 2,
    "vendors",
  );
  const waveOne = frames.at(-1)!;

  // A cell reads as running before its CLI has started, so the gate opens only once both CLIs are inside it; otherwise the first can leave before the second arrives and each counts only itself.
  await vi.waitFor(() => expect(readdirSync(activeDir)).toHaveLength(2), { timeout: 10_000, interval: 30 });
  writeFileSync(gate, "go");
  const final = await waitForProgress(client, "vendors", (progress) => progress.state === "finished");
  const maxConcurrent = Math.max(...readFileSync(concLog, "utf8").trim().split(NEWLINE).map(Number));

  return { vendorArmsSorted: runningArmsOf(waveOne).sort(), maxConcurrent, vendorsFinalState: final.state };
}

function writeVendorBinaries(scratch: string, activeDir: string, concLog: string, gate: string): void {
  const claudeLine = JSON.stringify({ type: "result", total_cost_usd: 0.1, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const codexMsg = JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) } });
  const codexDone = JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5 } });
  const scriptOf = (outputLines: string[]) =>
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
      `MY_MARK="${activeDir}/$$"`,
      'touch "$MY_MARK"',
      `ls "${activeDir}" | wc -l >> "${concLog}"`,
      `while [ ! -f "${gate}" ]; do sleep 0.03; done`,
      'rm -f "$MY_MARK"',
      ...outputLines.map((line) => `printf '%s%s' '${line}' '${NEWLINE}'`),
      "",
    ].join(NEWLINE);

  writeFileSync(join(scratch, "bin", "claude"), scriptOf([claudeLine]), { mode: 0o755 });
  writeFileSync(join(scratch, "bin", "codex"), scriptOf([codexMsg, codexDone]), { mode: 0o755 });
}

function runningArmsOf({ cells }: Progress): string[] {
  return cells.filter(({ state }) => state === "running").map(({ arm }) => arm);
}

async function testBudgetAndUncosted(repo: string, startSha: string) {
  const expensive = JSON.stringify({ type: "result", total_cost_usd: 0.6, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const uncosted = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    'case "$*" in',
    `  *claude-sonnet-5-5*) printf '%s%s' '${uncosted}' '${NEWLINE}' ;;`,
    `  *) printf '%s%s' '${expensive}' '${NEWLINE}' ;;`,
    "esac",
    "",
  ].join(NEWLINE);
  const env = isolatedCellEnv(dirsToRemove, script);
  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, dirsToRemove);

  writeTwoTaskExperiment({ repo, startSha, dir, id: "budgeted", overrides: { arms: [{ model: "claude-haiku-5-5" }], replicates: 2, parallel: 1, budget_usd: 1 } });
  const { final: budgetFinal } = await startAndWaitProgress(client, { id: "start-budget", type: "experiment.start", experiment_id: "budgeted", permission: "acceptEdits" });
  const budgetRefusal = await sendRequest(client, { id: "start-budget-again", type: "experiment.start", experiment_id: "budgeted", permission: "acceptEdits" });

  writeTwoTaskExperiment({ repo, startSha, dir, id: "uncosted-exp", overrides: { arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }], replicates: 1, parallel: 1, budget_usd: 10 } });
  const { final: uncostedFinal } = await startAndWaitProgress(client, { id: "start-uncosted", type: "experiment.start", experiment_id: "uncosted-exp", permission: "acceptEdits" });

  return {
    budgetState: budgetFinal.state,
    budgetCellStates: budgetFinal.cells.map(({ state }) => state),
    budgetSpent: Number(budgetFinal.spent_usd.toFixed(4)),
    budgetRefusal,
    uncostedCount: uncostedFinal.uncosted,
    uncostedSpent: Number(uncostedFinal.spent_usd.toFixed(4)),
  };
}

describe("experiment run orchestration", () => {
  it("runs replicate 1 before replicate 2, schedules by vendor up to parallel, caps budget, counts uncosted cells, and estimates cost", async () => {
    const { repo, startSha } = createSubjectRepo(dirsToRemove);
    const env = isolatedCellEnv(dirsToRemove, claudeScriptForCosts());
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, dirsToRemove);
    const order = await testRunOrder(repo, startSha, dir, client);
    const estimate = await testPlanEstimates(repo, startSha, dir, client);
    const vendors = await testVendorParallelism(repo, startSha);
    const budget = await testBudgetAndUncosted(repo, startSha);

    expect({ ...order, ...estimate, ...vendors, ...budget }).toEqual({
      startedReply: { started: "alpha", cells: 8 },
      firstFourReplicates: [true, true, true, true],
      lastFourReplicates: [true, true, true, true],
      alphaState: "finished",
      alphaQueried: "finished",
      estimateKnownCost: 2.4,
      estimateKnownMissing: [],
      estimateMixedMissing: ["claude-opus-5-5"],
      estimateNoneHasCost: false,
      estimateNoneMissing: ["claude-opus-5-5"],
      vendorArmsSorted: ["claude-haiku-5-5", "codex-mini"],
      maxConcurrent: 2,
      vendorsFinalState: "finished",
      budgetState: "budget_reached",
      budgetCellStates: ["done", "done", "waiting", "waiting"],
      budgetSpent: 1.2,
      budgetRefusal: { id: "start-budget-again", type: "refused", reason: "budgeted has reached its budget of $1" },
      uncostedCount: 2,
      uncostedSpent: 1.2,
    });
  });
});
