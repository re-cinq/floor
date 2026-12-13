import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NEWLINE,
  cellCollectionFiles,
  experimentSpec,
  createSubjectRepo,
  isolatedCellEnv,
  openExperimentStudio,
  packHashOf,
  runCellAndWait,
  sendRequest,
  writeExperimentSetup,
} from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const ARM = "claude-haiku-5-5";
const scratches: string[] = [];

afterEach(async () => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
  vi.unstubAllEnvs();
  await closeStartedStudios();
});

async function scoredCell(experimentId: string) {
  const env = isolatedCellEnv(scratches, agentThatSucceeds());
  const marker = join(env.scratch, "check-ran.txt");
  const { repo, startSha } = createSubjectRepo(scratches);
  const { dir, client } = await openExperimentStudio(cellCollectionFiles(), env.runEnv, scratches);

  writeExperimentSetup(dir, experimentId, { ...experimentSpec(repo, startSha), subject: { repo, checks: [{ name: "marks", command: `touch "${marker}"` }] } });

  const { cell } = await runCellAndWait(client, experimentId, ARM, "run");
  const version = String((cell.fingerprint as Record<string, unknown>).station_version);
  const folder = join(dir, "experiments", experimentId, "cells", version, "t-1", ARM, "rep-1");
  const checkout = join(env.cacheDir, "floor-studio", "cells", packHashOf(dir), experimentId, version, "t-1", ARM, "rep-1");

  rmSync(marker, { force: true });

  return { client, marker, folder, checkout };
}

function agentThatSucceeds(): string {
  const result = JSON.stringify({ type: "result", result: `Done.${NEWLINE}LORE_NODE_RESULT: success` });

  return `#!/bin/sh${NEWLINE}[ "$1" = "--version" ] && { echo 2.1.0; exit 0; }${NEWLINE}printf '%s\\n' '${result}'${NEWLINE}`;
}

async function firstCellOf(client: Client, experimentId: string): Promise<Record<string, unknown>> {
  const reply = await sendRequest(client, { id: "results", type: "experiment.results", experiment_id: experimentId });

  if (reply.type !== "result") throw new Error(`experiment.results refused: ${String(reply.reason)}`);

  return ((reply.result as Record<string, unknown>).cells as Record<string, unknown>[])[0] ?? {};
}

describe("experiment.results refuses to score checks it should not", () => {
  it("refuses a version that climbs out of the cells folder and neither runs a check nor writes checks.json", async () => {
    const { client, marker, folder } = await scoredCell("climb-exp");

    rmSync(join(folder, "checks.json"), { force: true });

    const reply = await sendRequest(client, { id: "climb", type: "experiment.results", experiment_id: "climb-exp", version: "../../../escape" });

    expect({ replyType: reply.type, checksWritten: existsSync(join(folder, "checks.json")), checkRan: existsSync(marker) }).toEqual({
      replyType: "refused",
      checksWritten: false,
      checkRan: false,
    });
  });

  it("does not rescore a done cell whose checkout is gone", async () => {
    const { client, marker, folder, checkout } = await scoredCell("gone-exp");

    rmSync(join(folder, "checks.json"), { force: true });
    rmSync(checkout, { recursive: true, force: true });

    const cell = await firstCellOf(client, "gone-exp");

    expect({ resultHasChecks: "checks" in cell, checksWritten: existsSync(join(folder, "checks.json")), checkRan: existsSync(marker) }).toEqual({
      resultHasChecks: false,
      checksWritten: false,
      checkRan: false,
    });
  });

  it("reports no checks for a checks.json that is not a checks score, and does not run the checks over it", async () => {
    const { client, marker, folder } = await scoredCell("forged-exp");
    const forged = `${JSON.stringify({ checks: [{ name: "marks", passed: "yes" }] })}${NEWLINE}`;

    writeFileSync(join(folder, "checks.json"), forged);

    const cell = await firstCellOf(client, "forged-exp");

    expect({ resultHasChecks: "checks" in cell, checksFile: readFileSync(join(folder, "checks.json"), "utf8"), checkRan: existsSync(marker) }).toEqual({
      resultHasChecks: false,
      checksFile: forged,
      checkRan: false,
    });
  });
});
