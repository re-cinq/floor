import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import { startStudio } from "./start-studio.js";
import { isolatedCellEnv, NEWLINE, sendRequest } from "./experiment-run-cell.fixtures.js";
import {
  CLUSTER_FLOOR_NAME,
  CLUSTER_ID,
  REMOTE_REPO_URL,
  briefForVisit,
  clusterCollectionFiles,
  reportVisit,
  runAndClaimClusterCell,
  runCellRequest,
  startMemoryClusterFloor,
  waitForCellFrame,
  writeFloorsConfig,
  type ClusterFloorRig,
} from "./experiment-run-cell-cluster.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, type Client } from "./studio.fixtures.js";

const GIT_AUTHOR = ["-c", "user.name=Author", "-c", "user.email=author@example.com"];
const ZERO_OID = "0000000000000000000000000000000000000000";
const BUDGET_USD = 10;
const REAL_GIT = "/usr/bin/git";
const PERFECT_GRADE = 5;
const LOW_GRADE = 1;
const JUDGE_COST_USD = 0.02;
const AGENT_COST_USD = 0.01;

export const JUDGE_MODEL = "claude-opus-5-5";
export const ARM_MODEL = "claude-haiku-5-5";

export interface BareRemote {
  bareRepo: string;
  workRepo: string;
  startSha: string;
  referenceSha: string;
}

export interface ScorableClusterRig {
  dir: string;
  client: Client;
  floorRig: ClusterFloorRig;
  scratch: string;
  cacheDir: string;
}

export async function cleanupClusterRig(scratches: string[], cleanups: Array<() => Promise<void>>): Promise<void> {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
  for (const stop of cleanups.splice(0)) await stop();
  await closeStartedStudios();
}

export function gitWithEnv(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env): string {
  return execFileSync(REAL_GIT, args, { cwd, env, encoding: "utf8" }).trim();
}

export function createBareSubjectRemote(scratches: string[], options: { refuseDelete?: boolean } = {}): BareRemote {
  const bareRepo = mkdtempSync(join(tmpdir(), "floor-cluster-bare-"));
  const workRepo = mkdtempSync(join(tmpdir(), "floor-cluster-work-"));

  scratches.push(bareRepo, workRepo);
  gitWithEnv(bareRepo, ["init", "--bare", "-q"]);
  gitWithEnv(bareRepo, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
  if (options.refuseDelete) writeRefuseDeleteHook(bareRepo);
  const startSha = seedStartCommit(bareRepo, workRepo);
  const referenceSha = seedReferenceCommit(bareRepo, workRepo);

  return { bareRepo, workRepo, startSha, referenceSha };
}

function seedStartCommit(bareRepo: string, workRepo: string): string {
  gitWithEnv(workRepo, ["init", "-q"]);
  writeFileSync(join(workRepo, "app.txt"), `broken${NEWLINE}`);
  gitWithEnv(workRepo, ["add", "app.txt"]);
  gitWithEnv(workRepo, [...GIT_AUTHOR, "commit", "-q", "-m", "start"]);
  gitWithEnv(workRepo, ["push", "-q", bareRepo, "HEAD:refs/heads/main"]);

  return gitWithEnv(workRepo, ["rev-parse", "HEAD"]);
}

function seedReferenceCommit(bareRepo: string, workRepo: string): string {
  gitWithEnv(workRepo, ["checkout", "-q", "-b", "ref"]);
  writeFileSync(join(workRepo, "app.txt"), `fixed${NEWLINE}`);
  writeFileSync(join(workRepo, "accept.sh"), ["#!/bin/sh", "grep -qx 'fixed' app.txt", ""].join(NEWLINE), { mode: 0o755 });
  gitWithEnv(workRepo, ["add", "app.txt", "accept.sh"]);
  gitWithEnv(workRepo, [...GIT_AUTHOR, "commit", "-q", "-m", "reference"]);
  gitWithEnv(workRepo, ["push", "-q", bareRepo, "HEAD:refs/heads/ref"]);

  return gitWithEnv(workRepo, ["rev-parse", "HEAD"]);
}

function writeRefuseDeleteHook(bareRepo: string): void {
  const hook = [
    "#!/bin/sh",
    "while read oldrev newrev refname; do",
    `  if [ "$newrev" = "${ZERO_OID}" ]; then`,
    '    echo "delete refused by remote policy" >&2',
    "    exit 1",
    "  fi",
    "done",
    "",
  ].join(NEWLINE);

  writeFileSync(join(bareRepo, "hooks", "pre-receive"), hook, { mode: 0o755 });
}

export function pushFixCommit(remote: BareRemote, branch: string): void {
  gitWithEnv(remote.workRepo, ["checkout", "-q", "-B", "agent-work", remote.startSha]);
  writeFileSync(join(remote.workRepo, "app.txt"), `fixed${NEWLINE}`);
  gitWithEnv(remote.workRepo, ["add", "app.txt"]);
  gitWithEnv(remote.workRepo, [...GIT_AUTHOR, "commit", "-q", "-m", "fix app"]);
  gitWithEnv(remote.workRepo, ["push", "-q", remote.bareRepo, `HEAD:refs/heads/${branch}`]);
}

export function pushUnrelatedCommit(scratches: string[], bareRepo: string, branch: string): void {
  const orphanRepo = mkdtempSync(join(tmpdir(), "floor-cluster-orphan-"));

  scratches.push(orphanRepo);
  gitWithEnv(orphanRepo, ["init", "-q"]);
  writeFileSync(join(orphanRepo, "app.txt"), `fixed${NEWLINE}`);
  gitWithEnv(orphanRepo, ["add", "app.txt"]);
  gitWithEnv(orphanRepo, [...GIT_AUTHOR, "commit", "-q", "-m", "unrelated"]);
  gitWithEnv(orphanRepo, ["push", "-q", bareRepo, `HEAD:refs/heads/${branch}`]);
}

export function remoteBranchesOf(bareRepo: string): string[] {
  const output = gitWithEnv(bareRepo, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);

  return output === "" ? [] : output.split(NEWLINE).sort();
}

export async function openScorableClusterRig(
  scratches: string[],
  cleanups: Array<() => Promise<void>>,
  bareRepo: string,
  options: { failFetchFlag?: string } = {},
): Promise<ScorableClusterRig> {
  const env = isolatedCellEnv(scratches, "");
  const driver = join(env.scratch, "claude-driver.mjs");

  writeFileSync(driver, fakeClaudeDriverSource());
  writeFileSync(
    join(env.scratch, "bin", "claude"),
    ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `exec "${process.execPath}" "${driver}" "$@"`, ""].join(NEWLINE),
    { mode: 0o755 },
  );
  if (options.failFetchFlag) writeGitFailOnceWrapper(join(env.scratch, "bin", "git"), options.failFetchFlag);
  const runEnv: Record<string, string> = {
    ...env.runEnv,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.${bareRepo}.insteadOf`,
    GIT_CONFIG_VALUE_0: REMOTE_REPO_URL,
  };
  const floorRig = await startMemoryClusterFloor(cleanups);

  writeFloorsConfig(scratches, [{ name: CLUSTER_FLOOR_NAME, url: floorRig.url, token_env: "CLUSTER_FLOOR_TEST_TOKEN" }]);
  const dir = collectionOnDisk(clusterCollectionFiles());

  scratches.push(dir);
  const studio = await startStudio({ dir, port: 0, hostKeys: [], runEnv });

  cleanups.push(() => studio.close());

  return { dir, client: await openClient(studio.url, { token: studio.token }), floorRig, scratch: env.scratch, cacheDir: env.cacheDir };
}

function fakeClaudeDriverSource(): string {
  const goodReply = JSON.stringify({ correctness: PERFECT_GRADE, completeness: PERFECT_GRADE, closeness: PERFECT_GRADE, rationale: "Matches the fix." });
  const badReply = JSON.stringify({ correctness: LOW_GRADE, completeness: LOW_GRADE, closeness: LOW_GRADE, rationale: "Missing fix." });
  const fixedText = JSON.stringify(`fixed${NEWLINE}`);
  const draftText = JSON.stringify(`draft${NEWLINE}`);
  const doneText = JSON.stringify(`Done.${NEWLINE}LORE_NODE_RESULT: success`);

  return [
    'import { readFileSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    "const args = process.argv.slice(2);",
    'const modelIdx = args.indexOf("--model");',
    'const model = modelIdx >= 0 ? args[modelIdx + 1] : "";',
    `if (model === ${JSON.stringify(JUDGE_MODEL)}) {`,
    '  const prompt = readFileSync(0, "utf8");',
    `  const reply = prompt.includes("+fixed") ? ${JSON.stringify(goodReply)} : ${JSON.stringify(badReply)};`,
    `  process.stdout.write(JSON.stringify({ type: "result", total_cost_usd: ${JUDGE_COST_USD}, result: reply }) + ${JSON.stringify(NEWLINE)});`,
    "} else {",
    `  writeFileSync(join(process.cwd(), "repo", "app.txt"), ${fixedText});`,
    `  writeFileSync(join(process.cwd(), "draft.md"), ${draftText});`,
    `  process.stdout.write(JSON.stringify({ type: "result", total_cost_usd: ${AGENT_COST_USD}, result: ${doneText} }) + ${JSON.stringify(NEWLINE)});`,
    "}",
    "",
  ].join(NEWLINE);
}

function writeGitFailOnceWrapper(wrapperPath: string, failFetchFlag: string): void {
  const script = [
    "#!/bin/sh",
    `if [ -f "${failFetchFlag}" ]; then`,
    '  case "$*" in',
    "    *fetch*|*ls-remote*)",
    `      rm -f "${failFetchFlag}"`,
    '      echo "fatal: simulated fetch failure" >&2',
    "      exit 128",
    "      ;;",
    "  esac",
    "fi",
    `exec "${REAL_GIT}" "$@"`,
    "",
  ].join(NEWLINE);

  rmSync(wrapperPath, { force: true });
  writeFileSync(wrapperPath, script, { mode: 0o755 });
}

export interface ScorableExperimentOptions {
  id: string;
  runsOn: "local" | { floor: string; cluster: string };
  repo: string;
  startSha: string;
  referenceSha?: string;
  checks: Array<{ name: string; command: string }>;
  acceptance?: string[];
  acceptanceCommand?: string;
  judgeModel?: string;
}

export function writeScorableExperiment(dir: string, options: ScorableExperimentOptions): void {
  const folder = join(dir, "experiments", options.id);

  mkdirSync(join(folder, "tasks"), { recursive: true });
  writeFileSync(join(folder, "tasks", "t-1.md"), `Fix app.txt.${NEWLINE}`);
  writeFileSync(join(folder, "experiment.json"), JSON.stringify(buildExperimentPayload(options), null, 2));
}

function buildExperimentPayload(options: ScorableExperimentOptions): Record<string, unknown> {
  return {
    id: options.id,
    line: "flow",
    station: "work",
    runs_on: options.runsOn,
    subject: { repo: options.repo, checks: options.checks, ...(options.acceptanceCommand ? { acceptance_command: options.acceptanceCommand } : {}) },
    tasks: [{
      id: "t-1",
      start_sha: options.startSha,
      needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "fix it" } },
      ...(options.referenceSha ? { reference_sha: options.referenceSha } : {}),
      ...(options.acceptance ? { acceptance: options.acceptance } : {}),
    }],
    arms: [{ model: ARM_MODEL }],
    replicates: 1,
    parallel: 1,
    budget_usd: BUDGET_USD,
    ...(options.judgeModel ? { judge: { model: options.judgeModel } } : {}),
  };
}

export async function runStandardClusterCell(
  rig: ScorableClusterRig,
  remote: BareRemote,
  options: { reqId: string; prepareBranch?: (branch: string) => void; checks?: Array<{ name: string; command: string }> },
) {
  writeScorableExperiment(rig.dir, {
    id: "alpha",
    runsOn: { floor: CLUSTER_FLOOR_NAME, cluster: CLUSTER_ID },
    repo: REMOTE_REPO_URL,
    startSha: remote.startSha,
    referenceSha: remote.referenceSha,
    checks: options.checks ?? [{ name: "has-app", command: "test -f app.txt" }],
  });
  const { claimed } = await runAndClaimClusterCell(rig, { id: options.reqId, experimentId: "alpha", task: "t-1", arm: ARM_MODEL });
  const branch = await branchForVisit(rig.floorRig, claimed.visitId);

  if (options.prepareBranch) options.prepareBranch(branch);
  await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });

  return { branch, cell: await waitForCellFrame(rig.client, "alpha") };
}

export async function runLocalComparisonCell(rig: ScorableClusterRig, experimentId: string, reqId: string) {
  const reply = await runCellRequest(rig.client, reqId, { experimentId, task: "t-1", arm: ARM_MODEL });

  if (reply.type === "refused") throw new Error(`local cell refused: ${String(reply.reason)}`);

  return waitForCellFrame(rig.client, experimentId);
}

export async function retryResultsAfterFetchFailure(rig: ScorableClusterRig, remote: BareRemote, folder: string, options: { checkLog: string; hadScoreError: boolean }) {
  await sendRequest(rig.client, { id: "read-1", type: "experiment.results", experiment_id: "alpha" });
  await sendRequest(rig.client, { id: "read-2", type: "experiment.results", experiment_id: "alpha" });
  const lateCell = options.hadScoreError ? (await rig.client.nextOfType("experiment.cell")).cell : undefined;
  const afterRead = await sendRequest(rig.client, { id: "read-3", type: "experiment.results", experiment_id: "alpha" });
  const storedAfter = readJson(join(folder, "cell.json"));
  const checkRuns = existsSync(options.checkLog) ? readFileSync(options.checkLog, "utf8").trim().split(NEWLINE) : [];

  return {
    lateState: lateCell?.state,
    lateScoreError: lateCell?.score_error,
    lateHasReference: lateCell?.reference !== undefined,
    storedScoreError: storedAfter.score_error,
    storedHasReference: storedAfter.reference !== undefined,
    checkRuns,
    remoteBranchesAfter: remoteBranchesOf(remote.bareRepo),
    afterCells: (afterRead.result as { cells: Array<Record<string, unknown>> }).cells.map((each) => ({
      hasReference: each.reference !== undefined,
      scoreError: each.score_error,
    })),
  };
}

export async function branchForVisit(floorRig: ClusterFloorRig, visitId: string): Promise<string> {
  const brief = await briefForVisit(floorRig, visitId);
  const need = brief?.needs.find((entry) => entry.name === "experiment_branch");

  if (!need || need.kind !== "value") throw new Error(`visit ${visitId} brief has no experiment_branch need`);

  return need.value;
}

export function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
}

export function readJsonIfPresent(file: string): Record<string, unknown> | undefined {
  return existsSync(file) ? readJson(file) : undefined;
}
