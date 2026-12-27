import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { experimentPlanHandler } from "./experiment-plan-request.js";
import { codexListWaitOf, modelsListHandler } from "./models-list-request.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { answerFrame } from "./requests.js";

const scratches: string[] = [];

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function contextWithCodex(body: string) {
  const scratch = scratchFolder("models-list-");
  const bin = join(scratch, "bin");

  mkdirSync(bin);
  writeFileSync(join(bin, "codex"), ["#!/bin/sh", body, ""].join("\n"), { mode: 0o755 });

  return { ...IDLE_CONTEXT, collectionDir: scratch, runEnv: { PATH: bin } };
}

const cliRows = (models: { model: string; sources: string[] }[]) => models.filter(({ sources }) => sources.includes("cli")).map(({ model }) => model);

function packWithArms(arms: unknown[]): string {
  const repo = scratchFolder("models-plan-repo-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

  git("init", "-q");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "init");
  const task = { id: "t-1", start_sha: git("rev-parse", "HEAD"), needs: { ticket: { value: "t-1" } } };
  const experiment = { id: "alpha", line: "flow", station: "work", runs_on: "local", subject: { repo, checks: [] }, tasks: [task], arms, replicates: 1, parallel: 1, budget_usd: 10 };

  const pack = scratchFolder("models-plan-");

  mkdirSync(join(pack, "experiments", "alpha"), { recursive: true });
  writeFileSync(join(pack, "experiments", "alpha", "experiment.json"), JSON.stringify(experiment));

  return pack;
}

function scratchFolder(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));

  scratches.push(folder);

  return folder;
}

async function planRefusal(collectionDir: string) {
  const refusal = await experimentPlanHandler
    .handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" })
    .then(
      () => "not refused",
      (error: Error) => error.message,
    );

  return { refusal, planWritten: existsSync(join(collectionDir, "experiments", "alpha", "plan.json")) };
}

describe("models.list refusals", () => {
  it("adds no cli row when codex debug models exits 0 but prints text that is not JSON", async () => {
    const answer = await modelsListHandler.handle(contextWithCodex("echo 'gpt-a is a model'"), { id: "m1", type: "models.list" });

    expect(cliRows(answer.models)).toEqual([]);
  });

  it("adds no cli row for entries whose slug is no string or that are no object, and none when models is no array", async () => {
    const shaped = await modelsListHandler.handle(contextWithCodex(`echo '{"models":[{"slug":5,"visibility":"list"},"gpt-z",{"visibility":"list"}]}'`), { id: "m1", type: "models.list" });
    const flat = await modelsListHandler.handle(contextWithCodex(`echo '{"models":"gpt-a"}'`), { id: "m2", type: "models.list" });

    expect({ shaped: cliRows(shaped.models), flat: cliRows(flat.models) }).toEqual({ shaped: [], flat: [] });
  });

  it("gives up on a codex debug models that never ends after its 50 ms wait and adds no cli row", async () => {
    const answer = await modelsListHandler.handle({ ...contextWithCodex(`echo '{"models":[{"slug":"gpt-a","visibility":"list"}]}'; exec /bin/sleep 60`), waits: { codexListMs: 50 } }, { id: "m1", type: "models.list" });

    expect(cliRows(answer.models)).toEqual([]);
  });

  it("gives codex debug models 10000 ms when the context names no wait, and 50 ms when waits.codexListMs is 50", () => {
    expect([codexListWaitOf(IDLE_CONTEXT), codexListWaitOf({ ...IDLE_CONTEXT, waits: { codexListMs: 50 } })]).toEqual([10_000, 50]);
  });

  it("refuses a models.list that carries a field beside id and type, naming it", async () => {
    expect(await answerFrame(JSON.stringify({ id: "m1", type: "models.list", path: "../elsewhere" }), IDLE_CONTEXT)).toMatchObject({ id: "m1", type: "refused", reason: expect.stringContaining("path") });
  });
});

describe("experiment.plan arm refusals", () => {
  it("refuses the plan of alpha with no arms, naming pick at least one model, and writes no plan.json", async () => {
    expect(await planRefusal(packWithArms([]))).toEqual({ refusal: "pick at least one model", planWritten: false });
  });

  it("refuses the plan of alpha with opus picked twice at high effort, and writes no plan.json", async () => {
    expect(await planRefusal(packWithArms([{ model: "opus", effort: "high" }, { model: "opus", effort: "high" }]))).toEqual({ refusal: "opus is picked twice", planWritten: false });
  });

  it("names gpt-half as unpriced when its agent prices only input, as models.list does, and not gpt-full", async () => {
    const collectionDir = packWithArms([{ model: "gpt-half" }, { model: "gpt-full" }]);
    const idle = await IDLE_CONTEXT.readCollection();
    const prices = { "gpt-half": { input_per_million: 1 }, "gpt-full": { input_per_million: 1, output_per_million: 2 } };
    const readCollection = () => Promise.resolve({ ...idle, agents: idle.agents.map((agent) => ({ ...agent, settings: { prices } })) });
    const plan = await experimentPlanHandler.handle({ ...IDLE_CONTEXT, collectionDir, readCollection }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" });

    expect(plan.estimate.unpriced).toEqual(["gpt-half"]);
  });
});
