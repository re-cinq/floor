import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { experimentPlanHandler } from "./experiment-plan-request.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

function packWithExperiment(changes: Record<string, unknown> = {}): string {
  const pack = mkdtempSync(join(tmpdir(), "experiment-plan-"));
  const { repo, sha } = subjectRepo();
  const task = (id: string) => ({ id, start_sha: sha, needs: { ticket: { value: id } } });

  mkdirSync(join(pack, "experiments", "alpha"), { recursive: true });
  writeFileSync(
    join(pack, "experiments", "alpha", "experiment.json"),
    JSON.stringify({
      id: "alpha",
      line: "flow",
      station: "work",
      runs_on: "local",
      subject: { repo, checks: [] },
      tasks: [task("t-1"), task("t-2")],
      arms: [{ model: "sonnet" }, { model: "opus", effort: "high" }],
      replicates: 2,
      parallel: 4,
      budget_usd: 10,
      judge: { model: "opus" },
      ...changes,
    }),
  );

  return pack;
}

function subjectRepo(): { repo: string; sha: string } {
  const repo = mkdtempSync(join(tmpdir(), "experiment-plan-repo-"));

  execFileSync("git", ["init"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "init"], { cwd: repo });

  return { repo, sha: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim() };
}

function writeEarlierCell(pack: string, replicate: number, cost?: number): void {
  const folder = join(pack, "experiments", "old", "cells", "v1", "t-1", "sonnet", `rep-${replicate}`);
  const fingerprint = { station_version: "v1", prompt_sha256: "x", model: "sonnet", cli_version: "1", start_sha: "x" };

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({ task: "t-1", arm: "sonnet", replicate, permission: "bypass", state: "done", fingerprint, produced: [], exit_code: 0, ...(cost === undefined ? {} : { cost_usd: cost }), wall_ms: 1, started_at: "2026-01-01T00:00:00Z" }),
  );
}

describe("experiment.plan", () => {
  it("answers the 8 cells of a 2 task, 2 arm, 2 replicate experiment and writes them to plan.json", async () => {
    const collectionDir = packWithExperiment();

    const answer = await experimentPlanHandler.handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" });
    const written = JSON.parse(readFileSync(join(collectionDir, "experiments", "alpha", "plan.json"), "utf8"));

    expect({ answer, written }).toEqual({
      answer: { id: "alpha", count: 8, cells: expect.any(Array), estimate: { waves: 2, maxCostUsd: 10, unpriced: ["sonnet", "opus"], noEstimate: ["sonnet", "opus-high"] } },
      written: { id: "alpha", count: 8, cells: expect.any(Array), estimate: { waves: 2, maxCostUsd: 10, unpriced: ["sonnet", "opus"], noEstimate: ["sonnet", "opus-high"] } },
    });
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#estimate
  it("estimates about 1.2 dollars for 4 sonnet cells after earlier sonnet cells of another experiment cost 0.2 and 0.4, and lists opus-high as having no estimate", async () => {
    const collectionDir = packWithExperiment();

    writeEarlierCell(collectionDir, 1, 0.2);
    writeEarlierCell(collectionDir, 2, 0.4);
    writeEarlierCell(collectionDir, 3);

    const { estimate } = await experimentPlanHandler.handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" });
    const { costUsd = 0, noEstimate } = estimate;

    expect({ costUsd: Number(costUsd.toFixed(4)), noEstimate }).toEqual({ costUsd: 1.2, noEstimate: ["opus-high"] });
  });

  it("estimates 0.6 dollars for 4 sonnet cells from an earlier cell of 0.15 and leaves out a cell.json that is not JSON", async () => {
    const collectionDir = packWithExperiment();
    const broken = join(collectionDir, "experiments", "old", "cells", "v1", "t-2", "sonnet", "rep-1");

    writeEarlierCell(collectionDir, 1, 0.15);
    mkdirSync(broken, { recursive: true });
    writeFileSync(join(broken, "cell.json"), "{ half written");

    const { estimate } = await experimentPlanHandler.handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" });

    expect(Number((estimate.costUsd ?? 0).toFixed(4))).toBe(0.6);
  });

  it("refuses the plan of experiment ghost, which has no folder, and creates none", async () => {
    const collectionDir = packWithExperiment();

    const refusal = await experimentPlanHandler
      .handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "ghost" })
      .then(() => "not refused", (error: Error) => error.message);

    expect({ refusal, folderMade: existsSync(join(collectionDir, "experiments", "ghost")) }).toEqual({
      refusal: 'experiment "ghost" does not exist',
      folderMade: false,
    });
  });

  it("refuses the plan of ../outside, an id that leaves experiments/, and writes no plan there", async () => {
    const collectionDir = packWithExperiment();
    mkdirSync(join(collectionDir, "outside"));
    writeFileSync(join(collectionDir, "outside", "experiment.json"), readFileSync(join(collectionDir, "experiments", "alpha", "experiment.json")));

    const refusal = await experimentPlanHandler
      .handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "../outside" })
      .then(() => "not refused", (error: Error) => error.message);

    expect({ refusal, planWritten: existsSync(join(collectionDir, "outside", "plan.json")) }).toEqual({
      refusal: 'experiment id "../outside" must be letters, digits, dots, dashes and underscores',
      planWritten: false,
    });
  });

  it("refuses the plan of alpha with 0 replicates, naming the problem, and writes no plan.json", async () => {
    const collectionDir = packWithExperiment({ replicates: 0 });

    const refusal = await experimentPlanHandler
      .handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" })
      .then(() => "not refused", (error: Error) => error.message);

    expect({ refusal, planWritten: existsSync(join(collectionDir, "experiments", "alpha", "plan.json")) }).toEqual({
      refusal: "replicates must be at least 1",
      planWritten: false,
    });
  });

  it("writes the plan of folder alpha into alpha even when its experiment.json says id beta", async () => {
    const collectionDir = packWithExperiment({ id: "beta" });

    const answer = await experimentPlanHandler.handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.plan", experiment_id: "alpha" });

    expect({
      answeredId: answer.id,
      alphaPlan: existsSync(join(collectionDir, "experiments", "alpha", "plan.json")),
      betaFolder: existsSync(join(collectionDir, "experiments", "beta")),
    }).toEqual({ answeredId: "alpha", alphaPlan: true, betaFolder: false });
  });
});
