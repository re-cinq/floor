import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanupAcceptance,
  createAcceptanceClaudeEnv,
  createAcceptanceRepo,
  readCellFile,
  runTaskCellAndWait,
  writeAcceptanceExperiment,
} from "./experiment-acceptance.fixtures.js";
import { cellCollectionFiles, openExperimentStudio, sendRequest } from "./experiment-run-cell.fixtures.js";

const TAIL_LIMIT = 4000;
const scratches: string[] = [];

afterEach(() => cleanupAcceptance(scratches, () => vi.unstubAllEnvs()));

describe("experiment acceptance red/green", () => {
  it("scores red-on-base/green-after as passed, unchanged tree as failed, forged acceptance file against reference_sha, task without acceptance without acceptance.json, keeps the acceptance file and reference_sha out of the cell checkout, and removes scoring copies", async () => {
    const { repo, startSha, refSha } = createAcceptanceRepo(scratches);
    const env = createAcceptanceClaudeEnv(scratches, refSha);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeAcceptanceExperiment(dir, "alpha", {
      repo,
      acceptanceCommand: env.acceptanceCommand,
      tasks: [
        { id: "t-pass", startSha, note: "fix", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] },
        { id: "t-fail", startSha, note: "noop", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] },
        { id: "t-cheat", startSha, note: "cheat", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] },
        { id: "t-none", startSha, note: "noop" },
      ],
    });

    expect(await runAlphaCells(dir, client, env)).toEqual({
      passJson: { red_on_base: true, green_after: true, passed: true, timed_out: false, tail: expect.any(String) },
      failJson: { red_on_base: true, green_after: false, passed: false, timed_out: false, tail: expect.stringContaining("TAIL_END") },
      failTailBounded: true,
      cheatJson: { red_on_base: true, green_after: false, passed: false, timed_out: false, tail: expect.stringContaining("TAIL_END") },
      noneJson: undefined,
      noneCellHasAcceptance: false,
      cellsHaveAcceptance: [
        { task: "t-pass", hasAcceptance: true },
        { task: "t-fail", hasAcceptance: true },
        { task: "t-cheat", hasAcceptance: true },
        { task: "t-none", hasAcceptance: false },
      ],
      observations: [
        { note: "fix", acceptanceExists: false, refShaInCheckout: false },
        { note: "noop", acceptanceExists: false, refShaInCheckout: false },
        { note: "cheat", acceptanceExists: false, refShaInCheckout: false },
        { note: "noop", acceptanceExists: false, refShaInCheckout: false },
      ],
      copiesRemoved: true,
    });
  });

  it("reuses baseline/<task>.json across cells of one task and check_tasks, re-runs when reference_sha changes, reports non-red tasks in check_tasks, and passes spaced filenames as one argument", async () => {
    const { repo, startSha, refSha, secondRefSha } = createAcceptanceRepo(scratches);
    const env = createAcceptanceClaudeEnv(scratches, refSha);
    const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

    writeAcceptanceExperiment(dir, "reuse", {
      repo,
      acceptanceCommand: env.acceptanceCommand,
      arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }],
      tasks: [
        { id: "t-spaced", startSha, note: "fix", referenceSha: refSha, acceptance: ["test/my acceptance test.cjs"] },
        { id: "t-already-green", startSha, note: "noop", referenceSha: refSha, acceptance: ["test/always-green.cjs"] },
      ],
    });

    expect(await runReuseAndCheckTasks(dir, client, env, secondRefSha)).toEqual({
      firstCheck: {
        id: "chk-1",
        type: "result",
        result: [
          { task: "t-spaced", red: true, tail: expect.any(String) },
          { task: "t-already-green", red: false, tail: expect.any(String) },
        ],
      },
      runsAfterCheck: 2,
      baselineBefore: { start_sha: startSha, reference_sha: refSha, files: ["test/my acceptance test.cjs"], command: expect.any(String), red: true, tail: expect.any(String) },
      runsAfterTwoCells: 4,
      runsAfterRefChange: 5,
      spacedArgs: expect.arrayContaining([["test/my acceptance test.cjs"]]),
      baselineAfterRefSha: secondRefSha,
    });
  });

  it("reports the three acceptance validation problems through experiment.validate", async () => {
    const { repo, startSha, refSha } = createAcceptanceRepo(scratches);
    const { client } = await openExperimentStudio(cellCollectionFiles(), {}, scratches);

    const noRef = await sendRequest(client, { id: "v1", type: "experiment.validate", experiment: validateSpec(repo, startSha, { acceptanceCommand: "true", task: { id: "t-no-ref", acceptance: ["test/red-then-green.cjs"] } }) });
    const noCmd = await sendRequest(client, { id: "v2", type: "experiment.validate", experiment: validateSpec(repo, startSha, { task: { id: "t-no-cmd", reference_sha: refSha, acceptance: ["test/red-then-green.cjs"] } }) });
    const missingFile = await sendRequest(client, { id: "v3", type: "experiment.validate", experiment: validateSpec(repo, startSha, { acceptanceCommand: "true", task: { id: "t-missing-file", reference_sha: refSha, acceptance: ["test/does-not-exist.cjs"] } }) });

    expect({ noRef: noRef.result, noCmd: noCmd.result, missingFile: missingFile.result }).toEqual({
      noRef: { problems: ["task t-no-ref has acceptance files and no reference_sha to take them from"] },
      noCmd: { problems: ["task t-no-cmd has acceptance files and the subject has no acceptance_command"] },
      missingFile: { problems: [`task t-missing-file acceptance file test/does-not-exist.cjs is not in ${refSha}`] },
    });
  });
});

async function runAlphaCells(dir: string, client: Parameters<typeof sendRequest>[0], env: ReturnType<typeof createAcceptanceClaudeEnv>) {
  const passCell = await runTaskCellAndWait(client, { experimentId: "alpha", task: "t-pass", arm: "claude-haiku-5-5", reqId: "r1" });
  const failCell = await runTaskCellAndWait(client, { experimentId: "alpha", task: "t-fail", arm: "claude-haiku-5-5", reqId: "r2" });
  const cheatCell = await runTaskCellAndWait(client, { experimentId: "alpha", task: "t-cheat", arm: "claude-haiku-5-5", reqId: "r3" });
  const noneCell = await runTaskCellAndWait(client, { experimentId: "alpha", task: "t-none", arm: "claude-haiku-5-5", reqId: "r4" });
  const failJson = readCellFile(dir, "alpha", failCell, "acceptance.json");
  const cellsReply = await sendRequest(client, { id: "c1", type: "experiment.results", experiment_id: "alpha" });

  return {
    passJson: readCellFile(dir, "alpha", passCell, "acceptance.json"),
    failJson,
    failTailBounded: typeof failJson?.tail === "string" && failJson.tail.length <= TAIL_LIMIT && failJson.tail.includes("TAIL_END") && !failJson.tail.includes("HEAD_START"),
    cheatJson: readCellFile(dir, "alpha", cheatCell, "acceptance.json"),
    noneJson: readCellFile(dir, "alpha", noneCell, "acceptance.json"),
    noneCellHasAcceptance: "acceptance" in noneCell,
    cellsHaveAcceptance: ((cellsReply.result as { cells: Record<string, unknown>[] }).cells).map((cell) => ({ task: cell.task, hasAcceptance: "acceptance" in cell })),
    observations: env.readObservations(),
    copiesRemoved: env.readRuns().every((run) => !existsSync(run.cwd)),
  };
}

async function runReuseAndCheckTasks(dir: string, client: Parameters<typeof sendRequest>[0], env: ReturnType<typeof createAcceptanceClaudeEnv>, secondRefSha: string) {
  const baselinePath = join(dir, "experiments", "reuse", "baseline", "t-spaced.json");
  const initial = await runInitialCheck(client, env, baselinePath);

  if (initial.firstCheck.type !== "result") return initial;

  return { ...initial, ...(await runTwoCellsAndRefChange({ dir, client, env, secondRefSha, baselinePath })) };
}

async function runTwoCellsAndRefChange({
  dir,
  client,
  env,
  secondRefSha,
  baselinePath,
}: {
  dir: string;
  client: Parameters<typeof sendRequest>[0];
  env: ReturnType<typeof createAcceptanceClaudeEnv>;
  secondRefSha: string;
  baselinePath: string;
}) {
  await runTaskCellAndWait(client, { experimentId: "reuse", task: "t-spaced", arm: "claude-haiku-5-5", reqId: "r1" });
  await runTaskCellAndWait(client, { experimentId: "reuse", task: "t-spaced", arm: "claude-sonnet-5-5", reqId: "r2" });
  const runsAfterTwoCells = env.readRuns().length;
  const storedPath = join(dir, "experiments", "reuse", "experiment.json");
  const stored = JSON.parse(readFileSync(storedPath, "utf8")) as { tasks: Record<string, unknown>[] };

  stored.tasks[0] = { ...stored.tasks[0], reference_sha: secondRefSha };
  writeFileSync(storedPath, JSON.stringify(stored, null, 2));
  await sendRequest(client, { id: "chk-2", type: "experiment.check_tasks", experiment_id: "reuse" });

  return {
    runsAfterTwoCells,
    runsAfterRefChange: env.readRuns().length,
    spacedArgs: env.readRuns().map((entry) => entry.args),
    baselineAfterRefSha: readJsonIfExists(baselinePath)?.reference_sha,
  };
}

async function runInitialCheck(client: Parameters<typeof sendRequest>[0], env: ReturnType<typeof createAcceptanceClaudeEnv>, baselinePath: string) {
  const firstCheck = await sendRequest(client, { id: "chk-1", type: "experiment.check_tasks", experiment_id: "reuse" });

  return {
    firstCheck,
    runsAfterCheck: env.readRuns().length,
    baselineBefore: readJsonIfExists(baselinePath),
  };
}

function readJsonIfExists(filePath: string): Record<string, unknown> | undefined {
  return existsSync(filePath) ? (JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>) : undefined;
}

function validateSpec(repo: string, startSha: string, options: { acceptanceCommand?: string; task: Record<string, unknown> }) {
  return {
    id: "val",
    line: "flow",
    station: "work",
    runs_on: "local",
    subject: { repo, checks: [], ...(options.acceptanceCommand ? { acceptance_command: options.acceptanceCommand } : {}) },
    tasks: [{ start_sha: startSha, needs: { ticket: { file: "tasks/t.md" }, repo: { git: "subject" }, note: { value: "n" } }, ...options.task }],
    arms: [{ model: "claude-haiku-5-5" }],
    replicates: 1,
    parallel: 1,
    budget_usd: 10,
    judge: { model: "claude-opus-5-5" },
  };
}
