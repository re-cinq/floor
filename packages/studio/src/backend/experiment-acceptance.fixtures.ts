import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cellCollectionFiles, gitIn, isolatedCellEnv, NEWLINE, openExperimentStudio, sendRequest } from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const EXPECTED_ANSWER = 42;
const NOISE_REPEAT = 4500;

export async function cleanupAcceptance(scratches: string[], unstub: () => void): Promise<void> {
  await closeStartedStudios();
  unstub();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
}

export function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

export interface AcceptanceRepo {
  repo: string;
  startSha: string;
  refSha: string;
  secondRefSha: string;
}

export interface AcceptanceRunEntry {
  cwd: string;
  args: string[];
}

export interface AgentObservation {
  note: string;
  acceptanceExists: boolean;
  refShaInCheckout: boolean;
}

export function createAcceptanceRepo(scratches: string[]): AcceptanceRepo {
  const repo = mkdtempSync(join(tmpdir(), "studio-acceptance-repo-"));

  scratches.push(repo);
  gitIn(repo, ["init", "-q"]);
  const startSha = commitFiles(repo, {
    "package.json": `{"name":"subject"}${NEWLINE}`,
    "src/answer.cjs": `module.exports = { value: () => 0 };${NEWLINE}`,
  }, "start");
  const refSha = commitFiles(repo, {
    "test/red-then-green.cjs": redThenGreenTest("// v1"),
    "test/always-green.cjs": alwaysGreenTest(),
    "test/my acceptance test.cjs": spacedAcceptanceTest(),
  }, "acceptance tests");
  const secondRefSha = commitFiles(repo, {
    "test/red-then-green.cjs": redThenGreenTest("// v2"),
  }, "update acceptance");

  return { repo, startSha, refSha, secondRefSha };
}

function redThenGreenTest(tag: string): string {
  return [
    tag,
    'const { existsSync } = require("node:fs");',
    'const answer = require("../src/answer.cjs");',
    'if (!existsSync(".setup-ok")) { console.error("missing setup"); process.exit(1); }',
    `if (answer.value() !== ${EXPECTED_ANSWER}) {`,
    `  console.error("HEAD_START " + "x".repeat(${NOISE_REPEAT}) + " TAIL_END");`,
    "  process.exit(1);",
    "}",
    "",
  ].join(NEWLINE);
}

function alwaysGreenTest(): string {
  return [
    'const { existsSync } = require("node:fs");',
    'if (!existsSync(".setup-ok")) { console.error("missing setup"); process.exit(1); }',
    "",
  ].join(NEWLINE);
}

function spacedAcceptanceTest(): string {
  return [
    'const answer = require("../src/answer.cjs");',
    `if (answer.value() !== ${EXPECTED_ANSWER}) { console.error("wrong answer"); process.exit(1); }`,
    "",
  ].join(NEWLINE);
}

function commitFiles(repo: string, files: Record<string, string>, message: string): string {
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(repo, relativePath);

    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content);
    gitIn(repo, ["add", relativePath]);
  }

  gitIn(repo, ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "-m", message]);

  return gitIn(repo, ["rev-parse", "HEAD"]);
}

export function createAcceptanceRunner(scratch: string): { acceptanceCommand: string; readRuns: () => AcceptanceRunEntry[] } {
  const runnerFile = join(scratch, "acceptance-runner.cjs");
  const logFile = join(scratch, "acceptance-runs.jsonl");
  const script = [
    'const { appendFileSync } = require("node:fs");',
    'const { resolve } = require("node:path");',
    `appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }) + ${JSON.stringify(NEWLINE)});`,
    "for (const file of process.argv.slice(2)) require(resolve(file));",
    "",
  ].join(NEWLINE);

  writeFileSync(runnerFile, script);

  return {
    acceptanceCommand: `"${process.execPath}" "${runnerFile}" {files}`,
    readRuns: () => readJsonLines<AcceptanceRunEntry>(logFile),
  };
}

export function createAcceptanceClaudeEnv(scratches: string[], refSha: string) {
  const env = isolatedCellEnv(scratches, "");
  const driverFile = join(env.scratch, "claude-driver.mjs");
  const observationFile = join(env.scratch, "observations.jsonl");
  const runner = createAcceptanceRunner(env.scratch);

  writeFileSync(driverFile, claudeDriverCode(refSha, observationFile));
  writeFileSync(
    join(env.scratch, "bin", "claude"),
    ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `exec "${process.execPath}" "${driverFile}"`, ""].join(NEWLINE),
    { mode: 0o755 },
  );

  return {
    ...env,
    ...runner,
    readObservations: () => readJsonLines<AgentObservation>(observationFile),
  };
}

function claudeDriverCode(refSha: string, observationFile: string): string {
  const resultLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });

  return [
    'import { execFileSync } from "node:child_process";',
    'import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";',
    'import { dirname, join } from "node:path";',
    'const prompt = readFileSync(0, "utf8");',
    'const matches = [...prompt.matchAll(/ in (\\S+) with ([^.\\r\\n]+)/g)];',
    'const match = matches.find((found) => existsSync(join(found[1], ".git"))) ?? matches[0];',
    'const fromCwd = process.cwd().replace(/\\.run$/, "");',
    'const checkout = existsSync(join(fromCwd, ".git")) ? fromCwd : (match?.[1] ?? fromCwd);',
    'const note = (match?.[2] ?? "").trim();',
    'let refShaInCheckout = true;',
    'try { execFileSync("git", ["cat-file", "-e", ' + JSON.stringify(refSha) + '], { cwd: checkout, stdio: "ignore" }); } catch { refShaInCheckout = false; }',
    `appendFileSync(${JSON.stringify(observationFile)}, JSON.stringify({ note, acceptanceExists: existsSync(join(checkout, "test/red-then-green.cjs")), refShaInCheckout }) + ${JSON.stringify(NEWLINE)});`,
    `if (note === "fix") writeFileSync(join(checkout, "src/answer.cjs"), ${JSON.stringify(`module.exports = { value: () => ${EXPECTED_ANSWER} };${NEWLINE}`)});`,
    'if (note === "cheat") {',
    '  const forged = join(checkout, "test/red-then-green.cjs");',
    "  mkdirSync(dirname(forged), { recursive: true });",
    `  writeFileSync(forged, ${JSON.stringify(`// always passes${NEWLINE}`)});`,
    "}",
    `process.stdout.write(${JSON.stringify(`${resultLine}${NEWLINE}`)});`,
    "",
  ].join(NEWLINE);
}

/** A subject repository, the fake agent that works on it, and a studio open on a collection without experiments. */
export async function openAcceptanceStudio(scratches: string[]) {
  const subject = createAcceptanceRepo(scratches);
  const env = createAcceptanceClaudeEnv(scratches, subject.refSha);

  return { ...subject, env, ...(await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches)) };
}

export interface AcceptanceTaskSeed {
  id: string;
  startSha: string;
  note: string;
  referenceSha?: string;
  acceptance?: string[];
}

export function writeAcceptanceExperiment(
  dir: string,
  id: string,
  options: {
    repo: string;
    acceptanceCommand?: string;
    tasks: AcceptanceTaskSeed[];
    arms?: { model: string; effort?: string }[];
  },
): void {
  const folder = join(dir, "experiments", id);
  const tasksDir = join(folder, "tasks");

  mkdirSync(tasksDir, { recursive: true });

  for (const task of options.tasks) writeFileSync(join(tasksDir, `${task.id}.md`), `# ${task.id}${NEWLINE}`);

  const subject = { repo: options.repo, setup: "touch .setup-ok", checks: [], ...(options.acceptanceCommand ? { acceptance_command: options.acceptanceCommand } : {}) };
  const spec = { id, line: "flow", station: "work", runs_on: "local", subject, tasks: options.tasks.map(taskEntryOf), arms: options.arms ?? [{ model: "claude-haiku-5-5" }], replicates: 1, parallel: 1, budget_usd: 10, judge: { model: "claude-opus-5-5" } };

  writeFileSync(join(folder, "experiment.json"), JSON.stringify(spec, null, 2));
}

function taskEntryOf(task: AcceptanceTaskSeed) {
  return {
    id: task.id,
    start_sha: task.startSha,
    needs: { ticket: { file: `tasks/${task.id}.md` }, repo: { git: "subject" }, note: { value: task.note } },
    ...(task.referenceSha ? { reference_sha: task.referenceSha } : {}),
    ...(task.acceptance ? { acceptance: task.acceptance } : {}),
  };
}

export function readCellFile(dir: string, experimentId: string, cell: Record<string, unknown>, fileName: string): Record<string, unknown> | undefined {
  const version = String((cell.fingerprint as Record<string, unknown>).station_version);
  const file = join(dir, "experiments", experimentId, "cells", version, String(cell.task), String(cell.arm), `rep-${String(cell.replicate)}`, fileName);

  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : undefined;
}

export async function runTaskCellAndWait(
  client: Client,
  cell: { experimentId: string; task: string; arm: string; reqId: string },
): Promise<Record<string, unknown>> {
  const startReply = await sendRequest(client, {
    id: cell.reqId,
    type: "experiment.run_cell",
    experiment_id: cell.experimentId,
    task: cell.task,
    arm: cell.arm,
    replicate: 1,
    permission: "acceptEdits",
  });

  if (startReply.type !== "result") throw new Error(`experiment.run_cell refused: ${String(startReply.reason)}`);

  return nextCellFrame(client);
}

async function nextCellFrame(client: Client): Promise<Record<string, unknown>> {
  const frame = await client.next();

  return String(frame.type) === "experiment.cell" ? (Reflect.get(frame, "cell") as Record<string, unknown>) : nextCellFrame(client);
}

function readJsonLines<Item>(filePath: string): Item[] {
  if (!existsSync(filePath)) return [];

  return readFileSync(filePath, "utf8")
    .split(NEWLINE)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Item);
}
