import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

it("refuses to judge again a cell that is not the experiment's, one of an experiment with no judge, one with no judge error, and one that ended in an error", async () => {
  const { dir, client } = await openJudged("normal", [{ result: GRADED, totalCostUsd: JUDGE_COST_USD }]);
  const ask = async (id: string, experiment: string, task: string) => Reflect.get(await sendRequest(client, { id, type: "experiment.judge_cell", experiment_id: experiment, task, arm: "claude-haiku-5-5", replicate: 1 }), "reason");
  const { id: judgedId, ...spec } = JSON.parse(readFileSync(join(dir, "experiments", "judged", "experiment.json"), "utf8")) as Record<string, unknown>;
  const cellFile = join(judgeCellFolder(dir, "judged", await runJudgeCell(client, { experimentId: "judged", task: "t-1", reqId: "run" })), "cell.json");

  writeJudgeExperiment(dir, "unjudged", { ...spec, judge: undefined }, ["t-1"]);
  const reasons = [await ask("a", String(judgedId), "t-9"), await ask("b", "unjudged", "t-1"), await ask("c", "judged", "t-1")];

  writeFileSync(cellFile, JSON.stringify({ ...(JSON.parse(readFileSync(cellFile, "utf8")) as object), state: "error", reason: "rate limit" }));

  expect([...reasons, await ask("d", "judged", "t-1")]).toEqual([
    "t-9/claude-haiku-5-5/rep-1 is not a cell of judged",
    "unjudged has no judge",
    "t-1/claude-haiku-5-5/rep-1 has no judge error to try again",
    "t-1/claude-haiku-5-5/rep-1 did not finish, so there is nothing to judge",
  ]);
});

it("answers experiment.results at once without the missing judge of a done cell, judges it once for two reads, and pushes the cell with its judge", async () => {
  const { env, dir, client } = await openJudged("normal", [{ result: GRADED, totalCostUsd: JUDGE_COST_USD }, { result: GRADED, totalCostUsd: JUDGE_COST_USD }]);
  const judgeFile = join(judgeCellFolder(dir, "judged", await runJudgeCell(client, { experimentId: "judged", task: "t-1", reqId: "run" })), "judge.json");
  const read = async (id: string) => ((await sendRequest(client, { id, type: "experiment.results", experiment_id: "judged" })).result as { cells: Record<string, unknown>[] }).cells[0];

  rmSync(judgeFile);
  const first = await read("read-1");
  const second = await read("read-2");
  const pushed = await nextJudgeCellPush(client);

  expect({ first: "judge" in first, second: "judge" in second, pushed: pushed.judge, stored: existsSync(judgeFile), calls: env.readJudgeCalls().length, summaryJudgeMean: summaryJudgeMeanOf(dir, "judged") }).toEqual({
    first: false,
    second: false,
    pushed: { model: JUDGE_MODEL, correctness: 4, completeness: 4, closeness: 4, rationale: "Fine.", cost_usd: JUDGE_COST_USD },
    stored: true,
    calls: 2,
    summaryJudgeMean: 4,
  });
});

it("rewrites summary.json with the grade of a judge that experiment.judge_cell ran again", async () => {
  const { env, dir, client } = await openJudged("normal", [{ result: "not json", totalCostUsd: JUDGE_COST_USD }]);

  await runJudgeCell(client, { experimentId: "judged", task: "t-1", reqId: "run" });
  env.setJudgeSteps([{ result: GRADED, totalCostUsd: JUDGE_COST_USD }]);
  await sendRequest(client, { id: "again", type: "experiment.judge_cell", experiment_id: "judged", task: "t-1", arm: "claude-haiku-5-5", replicate: 1 });
  await nextJudgeCellPush(client);

  expect(summaryJudgeMeanOf(dir, "judged")).toBe(4);
});

it("still pushes the cell that experiment.judge_cell judged again when summary.json cannot be written", async () => {
  const { env, dir, client } = await openJudged("normal", [{ result: "not json", totalCostUsd: JUDGE_COST_USD }]);
  const summaryFile = join(dir, "experiments", "judged", "summary.json");

  await runJudgeCell(client, { experimentId: "judged", task: "t-1", reqId: "run" });
  rmSync(summaryFile, { force: true });
  mkdirSync(summaryFile);
  env.setJudgeSteps([{ result: GRADED, totalCostUsd: JUDGE_COST_USD }]);
  await sendRequest(client, { id: "again", type: "experiment.judge_cell", experiment_id: "judged", task: "t-1", arm: "claude-haiku-5-5", replicate: 1 });

  expect((await nextJudgeCellPush(client)).judge).toEqual({ model: JUDGE_MODEL, correctness: 4, completeness: 4, closeness: 4, rationale: "Fine.", cost_usd: JUDGE_COST_USD });
});

function summaryJudgeMeanOf(dir: string, id: string): unknown {
  const { arms } = JSON.parse(readFileSync(join(dir, "experiments", id, "summary.json"), "utf8")) as { arms: Record<string, unknown>[] };

  return arms[0]?.judge_mean;
}
