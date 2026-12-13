import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupAcceptance, isRunning } from "./experiment-acceptance.fixtures.js";
import { CELL_COST_USD, JUDGE_MODEL, createJudgeEnv, createRepoWithRef, experimentBaseSpec, judgeCellFolder, nextJudgeCellPush, runJudgeCell, taskSeed, writeJudgeExperiment } from "./experiment-judge.fixtures.js";
import { cellCollectionFiles, openExperimentStudio, sendRequest } from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios } from "./studio.fixtures.js";

const JUDGE_COST_USD = 0.05;
const HANG_MS = 30_000;
const GRADED = JSON.stringify({ correctness: 4, completeness: 4, closeness: 4, rationale: "Fine." });
const scratches: string[] = [];

afterEach(() => cleanupAcceptance(scratches, () => vi.unstubAllEnvs()));

async function openJudged(note: string, steps: Parameters<typeof createJudgeEnv>[1]) {
  const env = createJudgeEnv(scratches, steps);
  const { repo, startSha, refSha } = createRepoWithRef(scratches);
  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

  writeJudgeExperiment(dir, "judged", experimentBaseSpec(repo, [taskSeed("t-1", startSha, note, refSha)], { model: JUDGE_MODEL }), ["t-1"]);

  return { env, repo, dir, client };
}

it("pushes a done cell with the judge's error when the judge cannot be asked, as when the subject repository is gone", async () => {
  const { repo, dir, client } = await openJudged("slow-arm", []);
  const reply = await sendRequest(client, { id: "run", type: "experiment.run_cell", experiment_id: "judged", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" });

  rmSync(repo, { recursive: true, force: true });
  const cell = await nextJudgeCellPush(client);
  const stored: unknown = JSON.parse(readFileSync(join(judgeCellFolder(dir, "judged", cell), "judge.json"), "utf8"));

  expect({ reply: reply.type, state: cell.state, judge: cell.judge, stored }).toEqual({
    reply: "result",
    state: "done",
    judge: { model: JUDGE_MODEL, error: expect.any(String) },
    stored: { model: JUDGE_MODEL, error: expect.any(String) },
  });
});

it("stops the judge it is running when Studio closes, and writes no judge.json", async () => {
  const { env, dir, client } = await openJudged("normal", [{ sleepMs: HANG_MS }]);

  client.send({ id: "run", type: "experiment.run_cell", experiment_id: "judged", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" });
  const pid = await vi.waitFor(() => env.readJudgePid() ?? expect.fail("the judge has not started"), { timeout: 15_000 });

  await closeStartedStudios();
  await vi.waitUntil(() => !isRunning(pid), { timeout: 5000 });

  expect(readdirJudgeFiles(dir)).toEqual([]);
});

it("counts the judge's cost in what the experiment has spent", async () => {
  const { client } = await openJudged("normal", [{ result: GRADED, totalCostUsd: JUDGE_COST_USD }]);

  await runJudgeCell(client, { experimentId: "judged", task: "t-1", reqId: "run" });
  const reply = await sendRequest(client, { id: "progress", type: "experiment.progress", experiment_id: "judged" });

  expect(Number(Number(Reflect.get(reply.result as object, "spent_usd")).toFixed(4))).toBe(Number((CELL_COST_USD + JUDGE_COST_USD).toFixed(4)));
});

function readdirJudgeFiles(dir: string): string[] {
  const cells = join(dir, "experiments", "judged", "cells");

  return existsSync(cells) ? readdirSync(cells, { recursive: true }).map(String).filter((name) => name.endsWith("judge.json")) : [];
}
