import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { NEWLINE, cellCollectionFiles, createSubjectRepo, experimentSpec, isolatedCellEnv, openExperimentStudio, sendRequest, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios } from "./studio.fixtures.js";

const scratches: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
  await closeStartedStudios();
});

it("keeps the success of an agent that removed the checkout's .git, with score_error in cell.json", async () => {
  const okLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const script = ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', "rm -rf repo/.git", `printf '%s%s' '${okLine}' '${NEWLINE}'`, ""].join(NEWLINE);
  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), isolatedCellEnv(scratches, script).runEnv, scratches);
  const { repo, startSha } = createSubjectRepo(scratches);
  const spec = experimentSpec(repo, startSha);
  const [task] = spec.tasks as Record<string, unknown>[];

  writeExperimentSetup(dir, "alpha", { ...spec, tasks: [{ ...task, expected_outcome: "success" }] });
  const request = { id: "r1", type: "experiment.run_cell", experiment_id: "alpha", task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "acceptEdits" };
  const reply = await sendRequest(client, request);
  const { cell } = await client.nextOfType("experiment.cell");
  const file = join(dir, "experiments", "alpha", "cells", cell.fingerprint.station_version, "t-1", "claude-haiku-5-5", "rep-1", "cell.json");

  expect({ reply: reply.type, stored: JSON.parse(readFileSync(file, "utf8")) as unknown }).toEqual({
    reply: "result",
    stored: expect.objectContaining({ state: "done", outcome: "success", outcome_matches: true, score_error: expect.stringContaining("not a git repository") }),
  });
});
