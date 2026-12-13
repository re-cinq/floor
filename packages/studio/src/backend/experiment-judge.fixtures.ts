import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitIn, isolatedCellEnv, NEWLINE, sendRequest } from "./experiment-run-cell.fixtures.js";
import type { Client } from "./studio.fixtures.js";

export const ARM_MODEL = "claude-haiku-5-5";
export const JUDGE_MODEL = "claude-opus-5-5";
export const CELL_COST_USD = 0.1;
export const OVERSIZED_DIFF_CHARS = 120_000;

export interface JudgeCallLog {
  argv: string[];
  cwd: string;
  emptyAtStart: boolean;
  prompt: string;
}

export interface JudgeStep {
  result?: string;
  totalCostUsd?: number;
  exitCode?: number;
  sleepMs?: number;
}

export function createJudgeEnv(scratches: string[], initialSteps: JudgeStep[] = []) {
  const env = isolatedCellEnv(scratches, "");
  const stepsFile = join(env.scratch, "judge-steps.json");
  const indexFile = join(env.scratch, "judge-index.txt");
  const judgeLogFile = join(env.scratch, "judge-calls.jsonl");
  const pidFile = join(env.scratch, "judge-pid.txt");
  const driverFile = join(env.scratch, "claude-judge-driver.mjs");

  writeFileSync(stepsFile, JSON.stringify(initialSteps));
  writeFileSync(indexFile, "0");
  writeFileSync(driverFile, driverScript({ stepsFile, indexFile, judgeLogFile, pidFile }));
  writeFileSync(
    join(env.scratch, "bin", "claude"),
    ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `exec "${process.execPath}" "${driverFile}" "$@"`, ""].join(NEWLINE),
    { mode: 0o755 },
  );

  const readJudgeCalls = (): JudgeCallLog[] =>
    existsSync(judgeLogFile) ? readFileSync(judgeLogFile, "utf8").split(NEWLINE).filter(Boolean).map((line) => JSON.parse(line) as JudgeCallLog) : [];

  return {
    ...env,
    setJudgeSteps: (steps: JudgeStep[]) => {
      writeFileSync(stepsFile, JSON.stringify(steps));
      writeFileSync(indexFile, "0");
    },
    readJudgeCalls,
    lastJudgePrompt: (): string => readJudgeCalls().at(-1)?.prompt ?? "",
    readJudgePid: (): number | undefined => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8").trim()) : undefined),
  };
}

function driverScript(paths: { stepsFile: string; indexFile: string; judgeLogFile: string; pidFile: string }): string {
  return [
    'import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'const args = process.argv.slice(2);',
    'const modelIndex = args.indexOf("--model");',
    'const model = modelIndex >= 0 ? args[modelIndex + 1] : "";',
    'const prompt = readFileSync(0, "utf8");',
    `if (model === ${JSON.stringify(JUDGE_MODEL)}) {`,
    ...judgeBranchLines(paths),
    "} else {",
    ...armBranchLines(),
    "}",
    "",
  ].join(NEWLINE);
}

function judgeBranchLines(paths: { stepsFile: string; indexFile: string; judgeLogFile: string; pidFile: string }): string[] {
  return [
    `  appendFileSync(${JSON.stringify(paths.judgeLogFile)}, JSON.stringify({ argv: args, cwd: process.cwd(), emptyAtStart: readdirSync(process.cwd()).length === 0, prompt }) + ${JSON.stringify(NEWLINE)});`,
    `  const steps = JSON.parse(readFileSync(${JSON.stringify(paths.stepsFile)}, "utf8"));`,
    `  const idx = Number(readFileSync(${JSON.stringify(paths.indexFile)}, "utf8"));`,
    `  writeFileSync(${JSON.stringify(paths.indexFile)}, String(idx + 1));`,
    "  const step = steps[idx] ?? {};",
    "  if (step.sleepMs) {",
    `    writeFileSync(${JSON.stringify(paths.pidFile)}, String(process.pid));`,
    "    setTimeout(() => process.exit(0), step.sleepMs);",
    "  } else if (step.exitCode && step.exitCode !== 0) {",
    "    process.exit(step.exitCode);",
    "  } else {",
    "    const line = { type: 'result', result: step.result ?? '', ...(step.totalCostUsd === undefined ? {} : { total_cost_usd: step.totalCostUsd }) };",
    `    process.stdout.write(JSON.stringify(line) + ${JSON.stringify(NEWLINE)});`,
    "  }",
  ];
}

function armBranchLines(): string[] {
  return [
    '  const cwd = process.cwd();',
    '  const checkout = cwd.endsWith(".run") ? cwd.slice(0, -4) : cwd;',
    '  if (prompt.includes("arm-error")) process.exit(1);',
    '  if (prompt.includes("slow-arm")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);',
    '  writeFileSync(join(process.cwd(), "draft.md"), "Draft text produced by agent.\\n");',
    '  if (existsSync(join(checkout, ".git"))) {',
    '    if (prompt.includes("big-diff")) {',
    `      writeFileSync(join(checkout, "big.txt"), "x".repeat(${OVERSIZED_DIFF_CHARS}) + ${JSON.stringify(NEWLINE)});`,
    "    } else {",
    '      writeFileSync(join(checkout, "answer.txt"), "agent-edit-marker\\n");',
    "    }",
    "  }",
    `  const resultText = ["Agent finished cleanly.", "LORE_NODE_RESULT: success"].join(${JSON.stringify(NEWLINE)});`,
    `  process.stdout.write(JSON.stringify({ type: "result", result: resultText, total_cost_usd: ${CELL_COST_USD} }) + ${JSON.stringify(NEWLINE)});`,
  ];
}

export function createRepoWithRef(scratches: string[]) {
  const repo = mkdtempSync(join(tmpdir(), "studio-judge-repo-"));

  scratches.push(repo);
  gitIn(repo, ["init", "-q"]);
  writeFileSync(join(repo, "secret.txt"), `untouched-secret-contents${NEWLINE}`);
  writeFileSync(join(repo, "answer.txt"), `seed${NEWLINE}`);
  gitIn(repo, ["add", "secret.txt", "answer.txt"]);
  gitIn(repo, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "start"]);
  const startSha = gitIn(repo, ["rev-parse", "HEAD"]);

  writeFileSync(join(repo, "answer.txt"), `reference-edit-marker${NEWLINE}`);
  gitIn(repo, ["add", "answer.txt"]);
  gitIn(repo, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "reference"]);
  const refSha = gitIn(repo, ["rev-parse", "HEAD"]);

  gitIn(repo, ["checkout", "-q", startSha]);

  return { repo, startSha, refSha };
}

export function taskSeed(id: string, startSha: string, noteValue: string, referenceSha?: string) {
  return {
    id,
    start_sha: startSha,
    needs: { ticket: { file: `tasks/${id}.md` }, repo: { git: "subject" }, note: { value: noteValue } },
    ...(referenceSha ? { reference_sha: referenceSha } : {}),
  };
}

export function writeJudgeExperiment(dir: string, id: string, spec: Record<string, unknown>, taskIds: string[]) {
  const folder = join(dir, "experiments", id);

  mkdirSync(join(folder, "tasks"), { recursive: true });
  for (const taskId of taskIds) writeFileSync(join(folder, "tasks", `${taskId}.md`), `# Task ${taskId}${NEWLINE}`);
  writeFileSync(join(folder, "experiment.json"), JSON.stringify({ id, ...spec }, null, 2));
}

export async function runJudgeCell(client: Client, input: { experimentId: string; task: string; reqId: string }) {
  const startReply = await sendRequest(client, {
    id: input.reqId,
    type: "experiment.run_cell",
    experiment_id: input.experimentId,
    task: input.task,
    arm: ARM_MODEL,
    replicate: 1,
    permission: "acceptEdits",
  });

  if (startReply.type !== "result") throw new Error(`experiment.run_cell refused: ${String(startReply.reason)}`);

  return nextJudgeCellPush(client);
}

export async function nextJudgeCellPush(client: Client): Promise<Record<string, unknown>> {
  const frame = await client.next();

  return String(frame.type) === "experiment.cell" ? (Reflect.get(frame, "cell") as Record<string, unknown>) : nextJudgeCellPush(client);
}

export function judgeCellFolder(dir: string, experimentId: string, cell: Record<string, unknown>) {
  const version = String((cell.fingerprint as Record<string, unknown>).station_version);

  return join(dir, "experiments", experimentId, "cells", version, String(cell.task), String(cell.arm), `rep-${String(cell.replicate)}`);
}

export function readJsonIfExists(filePath: string): Record<string, unknown> | undefined {
  return existsSync(filePath) ? (JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>) : undefined;
}

export async function readResultsSummary(client: Client, experimentId: string, reqId: string) {
  const reply = await sendRequest(client, { id: reqId, type: "experiment.results", experiment_id: experimentId });
  const result = (reply.result ?? {}) as Record<string, unknown>;
  const cells = (Reflect.get(result, "cells") ?? []) as Record<string, unknown>[];

  return { judgeCost: Reflect.get(result, "judge_cost_usd"), firstCellJudge: cells.at(0)?.judge };
}

export function experimentBaseSpec(repo: string, tasks: Record<string, unknown>[], judge?: Record<string, unknown>) {
  return {
    line: "flow",
    station: "work",
    runs_on: "local",
    subject: { repo, checks: [] },
    tasks,
    arms: [{ model: ARM_MODEL }],
    replicates: 1,
    parallel: 1,
    budget_usd: 10,
    ...(judge ? { judge } : {}),
  };
}
