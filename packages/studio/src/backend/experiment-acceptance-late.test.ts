import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupAcceptance, isRunning, openAcceptanceStudio, runTaskCellAndWait, writeAcceptanceExperiment } from "./experiment-acceptance.fixtures.js";
import { packHashOf, sendRequest } from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios } from "./studio.fixtures.js";

const ARM = "claude-haiku-5-5";
const scratches: string[] = [];

afterEach(() => cleanupAcceptance(scratches, () => vi.unstubAllEnvs()));

async function openAlpha() {
  const { repo, startSha, refSha, env, dir, client } = await openAcceptanceStudio(scratches);

  writeAcceptanceExperiment(dir, "alpha", { repo, acceptanceCommand: env.acceptanceCommand, tasks: [{ id: "t-pass", startSha, note: "fix", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] }] });
  const run = () => runTaskCellAndWait(client, { experimentId: "alpha", task: "t-pass", arm: ARM, reqId: "run" });

  const place = (version: string) => join("alpha", version, "t-pass", ARM, "rep-1");

  const resultsOf = async (id: string) => {
    const reply = await sendRequest(client, { id, type: "experiment.results", experiment_id: "alpha" });

    return (reply.result as { cells: Record<string, unknown>[] }).cells;
  };

  return {
    dir,
    client,
    env,
    run,
    resultsOf,
    resultFolder: (version: string) => join(dir, "experiments", "alpha", "cells", version, "t-pass", ARM, "rep-1"),
    checkout: (version: string) => join(env.cacheDir, "floor-studio", "cells", packHashOf(dir), place(version)),
  };
}

const versionOf = (cell: Record<string, unknown>) => String((cell.fingerprint as Record<string, unknown>).station_version);

describe("a done cell whose acceptance score is missing", () => {
  it("is answered at once without it, scored once for two reads, and pushed with acceptance passed", async () => {
    const { client, env, run, resultsOf, resultFolder } = await openAlpha();
    const file = join(resultFolder(versionOf(await run())), "acceptance.json");
    const runsBefore = env.readRuns().length;

    rmSync(file);
    const first = await resultsOf("read-1");
    const second = await resultsOf("read-2");
    const { cell } = await client.nextOfType("experiment.cell");
    const after = await resultsOf("read-3");

    expect({ first: first.map((each) => "acceptance" in each), second: second.length, pushed: cell.acceptance?.passed, after: after.map(({ acceptance }) => acceptance), stored: existsSync(file), runs: env.readRuns().length - runsBefore }).toEqual({
      first: [false],
      second: 1,
      pushed: true,
      after: [cell.acceptance],
      stored: true,
      runs: 1,
    });
  });

  it("stays unscored and leaves the results readable when its checkout is gone", async () => {
    const { env, run, resultsOf, resultFolder, checkout } = await openAlpha();
    const version = versionOf(await run());
    const runsBefore = env.readRuns().length;

    rmSync(join(resultFolder(version), "acceptance.json"));
    rmSync(checkout(version), { recursive: true });
    await resultsOf("read-1");

    expect({ cells: (await resultsOf("read-2")).map(({ state, acceptance }) => ({ state, acceptance })), runs: env.readRuns().length - runsBefore }).toEqual({ cells: [{ state: "done", acceptance: undefined }], runs: 0 });
  });
});

it("keeps a done cell whose acceptance tests could not run, and says why in acceptance_error until Studio restarts", async () => {
  const { dir, run, resultsOf, resultFolder } = await openAlpha();

  writeFileSync(join(dir, "experiments", "alpha", "baseline"), "a file where the folder goes");
  const cell = await run();
  const stored: unknown = JSON.parse(readFileSync(join(resultFolder(versionOf(cell)), "cell.json"), "utf8"));
  const reason = { state: "done", acceptance_error: expect.stringContaining("baseline") };

  expect({ cell, stored, read: await resultsOf("read-1") }).toMatchObject({ cell: reason, stored: { state: "done", outcome: "success" }, read: [reason] });
});

it("stops the acceptance tests it is running when Studio closes, and writes no score for them", async () => {
  const { repo, startSha, refSha, env, dir, client } = await openAcceptanceStudio(scratches);
  const pidFile = join(env.scratch, "pid");

  writeAcceptanceExperiment(dir, "alpha", { repo, acceptanceCommand: `echo $$ > '${pidFile}'; sleep 30; true {files}`, tasks: [{ id: "t-pass", startSha, note: "fix", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] }] });
  client.send({ id: "check", type: "experiment.check_tasks", experiment_id: "alpha" });
  const pid = await vi.waitFor(() => Number(/^\d+$/m.exec(readFileSync(pidFile, "utf8"))?.[0] ?? expect.fail("not started")));

  await closeStartedStudios();
  await vi.waitUntil(() => !isRunning(pid));

  expect(existsSync(join(dir, "experiments", "alpha", "baseline", "t-pass.json"))).toBe(false);
});

describe("experiment.check_tasks", () => {
  it("refuses an experiment whose subject has no acceptance_command, naming the problem", async () => {
    const { repo, startSha, refSha, dir, client } = await openAcceptanceStudio(scratches);

    writeAcceptanceExperiment(dir, "alpha", { repo, tasks: [{ id: "t-pass", startSha, note: "fix", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] }] });

    expect(await sendRequest(client, { id: "check", type: "experiment.check_tasks", experiment_id: "alpha" })).toEqual({ id: "check", type: "refused", reason: "task t-pass has acceptance files and the subject has no acceptance_command" });
  });

  it("answers no checks and prepares no checkout when no task has acceptance files", async () => {
    const { repo, startSha, env, dir, client } = await openAcceptanceStudio(scratches);

    writeAcceptanceExperiment(dir, "alpha", { repo, acceptanceCommand: env.acceptanceCommand, tasks: [{ id: "t-none", startSha, note: "noop" }] });
    const { result } = await sendRequest(client, { id: "check", type: "experiment.check_tasks", experiment_id: "alpha" });

    expect({ result, prepared: existsSync(join(env.cacheDir, "floor-studio")) }).toEqual({ result: [], prepared: false });
  });
});

it("runs no acceptance tests for a cell that ended in an error", async () => {
  const { env, run, resultFolder } = await openAlpha();

  writeFileSync(join(env.scratch, "bin", "claude"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const cell = await run();

  expect({ state: cell.state, acceptance: cell.acceptance, stored: existsSync(join(resultFolder(versionOf(cell)), "acceptance.json")), runs: env.readRuns().length }).toEqual({ state: "error", acceptance: undefined, stored: false, runs: 0 });
});
