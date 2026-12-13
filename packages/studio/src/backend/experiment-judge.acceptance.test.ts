import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "../protocol.js";
import { cleanupAcceptance, isRunning } from "./experiment-acceptance.fixtures.js";
import {
  ARM_MODEL,
  CELL_COST_USD,
  JUDGE_MODEL,
  createJudgeEnv,
  createRepoWithRef,
  experimentBaseSpec,
  judgeCellFolder,
  nextJudgeCellPush,
  readJsonIfExists,
  readResultsSummary,
  runJudgeCell,
  taskSeed,
  writeJudgeExperiment,
  type JudgeCallLog,
} from "./experiment-judge.fixtures.js";
import { NEWLINE, cellCollectionFiles, openExperimentStudio, sendRequest } from "./experiment-run-cell.fixtures.js";
import type { Client } from "./studio.fixtures.js";

const JUDGE_COST_USD = 0.05;
const FIRST_TRY_COST_USD = 0.02;
const SECOND_TRY_COST_USD = 0.03;
const RETRY_TOTAL_COST_USD = 0.05;
const REJUDGE_FIRST_COST_USD = 0.01;
const REJUDGE_NEW_COST_USD = 0.04;
const GRADE_THREE = 3;
const GRADE_FOUR = 4;
const GRADE_FIVE = 5;
const BAD_GRADE = 7;
const DIFF_CHAR_LIMIT = 100_000;
const MAX_PROMPT_WITH_CUT_DIFF = 110_000;
const TEN_MINUTES_MS = 600_000;
const SHORT_TIMEOUT_MS = 150;
const HANG_MS = 30_000;

const scratches: string[] = [];

afterEach(() => cleanupAcceptance(scratches, () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
}));

function inspectFirstCall(firstCall: JudgeCallLog | undefined) {
  if (!firstCall) return { present: false };

  return {
    present: true,
    argvHasModel: firstCall.argv.includes(JUDGE_MODEL),
    argvHasEffort: firstCall.argv.includes("high"),
    argvHasAcceptEdits: firstCall.argv.includes("acceptEdits"),
    emptyAtStart: firstCall.emptyAtStart,
    tempRemoved: !existsSync(firstCall.cwd),
    promptHasStationDesc: firstCall.prompt.includes("Works a task."),
    promptHasFileNeed: firstCall.prompt.includes("# Task t-1"),
    promptHasValueNeed: firstCall.prompt.includes("normal"),
    promptNamesGitNeed: firstCall.prompt.includes("repo"),
    promptOmitsGitNeedFiles: !firstCall.prompt.includes("untouched-secret-contents"),
    promptHasOutcome: firstCall.prompt.includes("success"),
    promptHasAnswer: firstCall.prompt.includes("Agent finished cleanly."),
    promptHasProduce: firstCall.prompt.includes("Draft text produced by agent."),
    promptHasAgentDiff: firstCall.prompt.includes("agent-edit-marker"),
    promptHasRefDiff: firstCall.prompt.includes("reference-edit-marker"),
    promptAsksJson: /json/i.test(firstCall.prompt),
    promptOmitsArmModel: !firstCall.prompt.includes(ARM_MODEL),
  };
}

async function runNoRefCase(client: Client, dir: string, env: ReturnType<typeof createJudgeEnv>) {
  env.setJudgeSteps([{ result: JSON.stringify({ correctness: GRADE_FIVE, completeness: GRADE_FOUR, rationale: "Good without ref." }), totalCostUsd: FIRST_TRY_COST_USD }]);
  const cell = await runJudgeCell(client, { experimentId: "cases", task: "t-noref", reqId: "r1" });
  const prompt = env.lastJudgePrompt();
  const judgeJson = readJsonIfExists(join(judgeCellFolder(dir, "cases", cell), "judge.json"));

  return { noRefHasCloseness: judgeJson !== undefined && "closeness" in judgeJson, noRefPromptHasRefSection: /reference diff|reference_sha|closeness/i.test(prompt) };
}

async function runBigDiffCase(client: Client, env: ReturnType<typeof createJudgeEnv>) {
  env.setJudgeSteps([{ result: JSON.stringify({ correctness: GRADE_FOUR, completeness: GRADE_FOUR, rationale: "Cut diff." }), totalCostUsd: FIRST_TRY_COST_USD }]);
  await runJudgeCell(client, { experimentId: "cases", task: "t-big", reqId: "r2" });
  const bigPrompt = env.lastJudgePrompt();

  return bigPrompt.length < MAX_PROMPT_WITH_CUT_DIFF && bigPrompt.length <= DIFF_CHAR_LIMIT + MAX_PROMPT_WITH_CUT_DIFF && /cut|truncat/i.test(bigPrompt);
}

async function runRetryCase(client: Client, dir: string, env: ReturnType<typeof createJudgeEnv>) {
  env.setJudgeSteps([
    { result: "not valid json", totalCostUsd: FIRST_TRY_COST_USD },
    { result: ["```json", JSON.stringify({ correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Recovered on retry." }), "```"].join(NEWLINE), totalCostUsd: SECOND_TRY_COST_USD },
  ]);
  const cell = await runJudgeCell(client, { experimentId: "cases", task: "t-retry", reqId: "r3" });
  const retryPromptExplainsReason = /json/i.test(env.lastJudgePrompt());
  const retryJudge = readJsonIfExists(join(judgeCellFolder(dir, "cases", cell), "judge.json"));

  return { retryPromptExplainsReason, retryJudge };
}

async function runOutOfRangeCase(client: Client, dir: string, env: ReturnType<typeof createJudgeEnv>) {
  env.setJudgeSteps([
    { result: JSON.stringify({ correctness: BAD_GRADE, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Out of range." }), totalCostUsd: FIRST_TRY_COST_USD },
    { result: JSON.stringify({ correctness: BAD_GRADE, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Still out of range." }), totalCostUsd: SECOND_TRY_COST_USD },
  ]);
  const rangeCell = await runJudgeCell(client, { experimentId: "cases", task: "t-range", reqId: "r4" });
  const rangeFolder = judgeCellFolder(dir, "cases", rangeCell);
  const rangeCellDisk = readJsonIfExists(join(rangeFolder, "cell.json"));

  return {
    rangeJudge: readJsonIfExists(join(rangeFolder, "judge.json")),
    rangeCellUnchanged: rangeCellDisk?.state === "done" && !("judge" in rangeCellDisk),
  };
}

async function validateExperimentProblems(client: Client, experimentId: string, spec: Record<string, unknown>) {
  const reply = await sendRequest(client, { id: `val-${experimentId}`, type: "experiment.validate", experiment: { id: experimentId, ...spec } });

  return (reply.result as { problems: string[] }).problems;
}

async function runNoJudgeAndErrorCases(client: Client, dir: string, baseSpec: Record<string, unknown>, tasks: { errorTask: Record<string, unknown> }) {
  writeJudgeExperiment(dir, "no-judge", baseSpec, ["t-1"]);
  const noJudgeCell = await runJudgeCell(client, { experimentId: "no-judge", task: "t-1", reqId: "run-nj" });
  const noJudgeResults = await readResultsSummary(client, "no-judge", "res-nj");

  writeJudgeExperiment(dir, "err-cell", { ...baseSpec, tasks: [tasks.errorTask], judge: { model: JUDGE_MODEL } }, ["t-1"]);
  const errorCell = await runJudgeCell(client, { experimentId: "err-cell", task: "t-1", reqId: "run-err" });

  return {
    noJudgeFileExists: existsSync(join(judgeCellFolder(dir, "no-judge", noJudgeCell), "judge.json")),
    noJudgeTotalCost: noJudgeResults.judgeCost,
    errorCellFileExists: existsSync(join(judgeCellFolder(dir, "err-cell", errorCell), "judge.json")),
  };
}

async function runTimeoutCase(client: Client, dir: string, env: ReturnType<typeof createJudgeEnv>, baseSpec: Record<string, unknown>) {
  const realSetTimeout = globalThis.setTimeout;

  vi.spyOn(globalThis, "setTimeout").mockImplementation(((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) =>
    realSetTimeout(callback, typeof delay === "number" && delay >= TEN_MINUTES_MS ? SHORT_TIMEOUT_MS : delay, ...args)) as typeof setTimeout);
  writeJudgeExperiment(dir, "judge-timeout", { ...baseSpec, judge: { model: JUDGE_MODEL } }, ["t-1"]);
  env.setJudgeSteps([{ sleepMs: HANG_MS }]);
  const timeoutCell = await runJudgeCell(client, { experimentId: "judge-timeout", task: "t-1", reqId: "run-to" });
  const judgePid = env.readJudgePid();

  if (judgePid !== undefined) await vi.waitUntil(() => !isRunning(judgePid));

  return {
    timeoutJudge: readJsonIfExists(join(judgeCellFolder(dir, "judge-timeout", timeoutCell), "judge.json")),
    timedOutPidStopped: judgePid !== undefined && !isRunning(judgePid),
  };
}

describe("experiment LLM judge", () => {
  it("judges a done cell via agentCommand in a removed empty temp dir, skips run records, includes required prompt parts without the arm model, writes judge.json, and keeps cell cost apart", async () => {
    const env = createJudgeEnv(scratches, [
      { result: JSON.stringify({ correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_THREE, rationale: "Solid fix." }), totalCostUsd: JUDGE_COST_USD },
    ]);
    const { repo, startSha, refSha } = createRepoWithRef(scratches);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeJudgeExperiment(dir, "alpha", experimentBaseSpec(repo, [taskSeed("t-1", startSha, "normal", refSha)], { model: JUDGE_MODEL, effort: "high" }), ["t-1"]);
    const pushedCell = await runJudgeCell(client, { experimentId: "alpha", task: "t-1", reqId: "run-1" });
    const folder = judgeCellFolder(dir, "alpha", pushedCell);
    const cellOnDisk = readJsonIfExists(join(folder, "cell.json"));
    const results = await readResultsSummary(client, "alpha", "res-1");
    const judgeCalls = env.readJudgeCalls();

    expect({
      protocol: PROTOCOL_VERSION,
      pushedJudge: pushedCell.judge,
      judgeJson: readJsonIfExists(join(folder, "judge.json")),
      cellCost: cellOnDisk?.cost_usd,
      cellHasJudge: cellOnDisk !== undefined && "judge" in cellOnDisk,
      resultsJudgeCost: results.judgeCost,
      resultsCellJudge: results.firstCellJudge,
      judgeCallCount: judgeCalls.length,
      firstCall: inspectFirstCall(judgeCalls.at(0)),
      runRecordCount: readdirSync(join(dir, ".floor-studio", "runs")).length,
    }).toEqual({
      protocol: PROTOCOL_VERSION,
      pushedJudge: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_THREE, rationale: "Solid fix.", cost_usd: JUDGE_COST_USD },
      judgeJson: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_THREE, rationale: "Solid fix.", cost_usd: JUDGE_COST_USD },
      cellCost: CELL_COST_USD,
      cellHasJudge: false,
      resultsJudgeCost: JUDGE_COST_USD,
      resultsCellJudge: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_THREE, rationale: "Solid fix.", cost_usd: JUDGE_COST_USD },
      judgeCallCount: 1,
      firstCall: {
        present: true,
        argvHasModel: true,
        argvHasEffort: true,
        argvHasAcceptEdits: true,
        emptyAtStart: true,
        tempRemoved: true,
        promptHasStationDesc: true,
        promptHasFileNeed: true,
        promptHasValueNeed: true,
        promptNamesGitNeed: true,
        promptOmitsGitNeedFiles: true,
        promptHasOutcome: true,
        promptHasAnswer: true,
        promptHasProduce: true,
        promptHasAgentDiff: true,
        promptHasRefDiff: true,
        promptAsksJson: true,
        promptOmitsArmModel: true,
      },
      runRecordCount: 1,
    });
  });

  it("omits closeness without reference_sha, cuts diffs over 100 000 chars, retries once summing cost on bad or fenced replies, and records error on two bad replies or grade 7", async () => {
    const env = createJudgeEnv(scratches);
    const { repo, startSha, refSha } = createRepoWithRef(scratches);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeJudgeExperiment(
      dir,
      "cases",
      experimentBaseSpec(repo, [taskSeed("t-noref", startSha, "normal"), taskSeed("t-big", startSha, "big-diff"), taskSeed("t-retry", startSha, "normal", refSha), taskSeed("t-range", startSha, "normal", refSha)], { model: JUDGE_MODEL }),
      ["t-noref", "t-big", "t-retry", "t-range"],
    );
    const noRef = await runNoRefCase(client, dir, env);
    const bigPromptBounded = await runBigDiffCase(client, env);
    const retry = await runRetryCase(client, dir, env);
    const range = await runOutOfRangeCase(client, dir, env);

    expect({
      ...noRef,
      bigPromptBounded,
      ...retry,
      ...range,
    }).toEqual({
      noRefHasCloseness: false,
      noRefPromptHasRefSection: false,
      bigPromptBounded: true,
      retryPromptExplainsReason: true,
      retryJudge: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Recovered on retry.", cost_usd: RETRY_TOTAL_COST_USD },
      rangeJudge: { model: JUDGE_MODEL, error: expect.stringMatching(/^the judge's answer could not be read: /), cost_usd: RETRY_TOTAL_COST_USD },
      rangeCellUnchanged: true,
    });
  });

  it("runs no judge when judge is omitted or cell errors, records errors on non-zero exit or 10-minute timeout, and validates judge model availability", async () => {
    const env = createJudgeEnv(scratches);
    const { repo, startSha } = createRepoWithRef(scratches);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);
    const baseSpec = experimentBaseSpec(repo, [taskSeed("t-1", startSha, "normal")]);
    const skipped = await runNoJudgeAndErrorCases(client, dir, baseSpec, { errorTask: taskSeed("t-1", startSha, "arm-error") });

    writeJudgeExperiment(dir, "judge-exit", { ...baseSpec, judge: { model: JUDGE_MODEL } }, ["t-1"]);
    env.setJudgeSteps([{ exitCode: 1 }]);
    const exitCell = await runJudgeCell(client, { experimentId: "judge-exit", task: "t-1", reqId: "run-exit" });
    const judgeCallsBeforeTimeout = env.readJudgeCalls().length;
    const timeout = await runTimeoutCase(client, dir, env, baseSpec);

    expect({
      noJudgeProblems: await validateExperimentProblems(client, "no-judge", baseSpec),
      missingCliProblems: await validateExperimentProblems(client, "bad-cli", { ...baseSpec, judge: { model: "gpt-6" } }),
      unsupportedProblems: await validateExperimentProblems(client, "bad-vendor", { ...baseSpec, judge: { model: "opencode-x" } }),
      ...skipped,
      judgeCallsBeforeTimeout,
      exitJudge: readJsonIfExists(join(judgeCellFolder(dir, "judge-exit", exitCell), "judge.json")),
      ...timeout,
    }).toEqual({
      noJudgeProblems: [],
      missingCliProblems: ["the judge gpt-6 cannot run here: codex is not on the PATH"],
      unsupportedProblems: ["the judge opencode-x cannot run here: Studio cannot run opencode models"],
      noJudgeFileExists: false,
      noJudgeTotalCost: 0,
      errorCellFileExists: false,
      judgeCallsBeforeTimeout: 1,
      exitJudge: { model: JUDGE_MODEL, error: expect.any(String) },
      timeoutJudge: { model: JUDGE_MODEL, error: expect.any(String) },
      timedOutPidStopped: true,
    });
  });

  it("re-judges an errored cell on experiment.judge_cell, replaces judge.json, keeps cell.json byte-for-byte identical, and updates experiment.results", async () => {
    const env = createJudgeEnv(scratches, [
      { result: "not json", totalCostUsd: REJUDGE_FIRST_COST_USD },
      { result: "still not json", totalCostUsd: REJUDGE_FIRST_COST_USD },
    ]);
    const { repo, startSha, refSha } = createRepoWithRef(scratches);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeJudgeExperiment(dir, "rejudge", experimentBaseSpec(repo, [taskSeed("t-1", startSha, "normal", refSha)], { model: JUDGE_MODEL }), ["t-1"]);
    const initialCell = await runJudgeCell(client, { experimentId: "rejudge", task: "t-1", reqId: "run-1" });
    const folder = judgeCellFolder(dir, "rejudge", initialCell);
    const cellBytesBefore = readFileSync(join(folder, "cell.json"), "utf8");
    const initialJudge = readJsonIfExists(join(folder, "judge.json"));

    env.setJudgeSteps([{ result: JSON.stringify({ correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Fixed on re-judge." }), totalCostUsd: REJUDGE_NEW_COST_USD }]);
    const judgeReply = await sendRequest(client, { id: "judge-1", type: "experiment.judge_cell", experiment_id: "rejudge", task: "t-1", arm: ARM_MODEL, replicate: 1 });
    const pushedAfter = judgeReply.type === "result" ? await nextJudgeCellPush(client) : undefined;
    const resultsAfter = await readResultsSummary(client, "rejudge", "res-after");

    expect({
      initialJudgeError: typeof initialJudge?.error === "string",
      judgeReply,
      pushedJudge: pushedAfter?.judge,
      updatedJudge: readJsonIfExists(join(folder, "judge.json")),
      cellBytesIdentical: cellBytesBefore === readFileSync(join(folder, "cell.json"), "utf8"),
      resultsJudgeCost: resultsAfter.judgeCost,
      resultsCellJudge: resultsAfter.firstCellJudge,
      runRecordCount: readdirSync(join(dir, ".floor-studio", "runs")).length,
    }).toEqual({
      initialJudgeError: true,
      judgeReply: { id: "judge-1", type: "result", result: { judged: expect.any(String) } },
      pushedJudge: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Fixed on re-judge.", cost_usd: REJUDGE_NEW_COST_USD },
      updatedJudge: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Fixed on re-judge.", cost_usd: REJUDGE_NEW_COST_USD },
      cellBytesIdentical: true,
      resultsJudgeCost: REJUDGE_NEW_COST_USD,
      resultsCellJudge: { model: JUDGE_MODEL, correctness: GRADE_FOUR, completeness: GRADE_FIVE, closeness: GRADE_FOUR, rationale: "Fixed on re-judge.", cost_usd: REJUDGE_NEW_COST_USD },
      runRecordCount: 1,
    });
  });
});
