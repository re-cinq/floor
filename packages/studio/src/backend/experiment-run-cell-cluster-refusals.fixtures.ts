import { existsSync, readdirSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { vi } from "vitest";
import { CLUSTER_FLOOR_NAME, listAgentDefinitions, listLines, listRuns, runCellRequest, waitForCellFrame, writeClusterExperiment, type ClusterRig } from "./experiment-run-cell-cluster.fixtures.js";
import { closeStartedStudios } from "./studio.fixtures.js";

const HTTP_OK = 200;

export async function tearDownClusterRigs(scratches: string[], cleanups: Array<() => Promise<void>>): Promise<void> {
  const stops = cleanups.splice(0);
  const folders = scratches.splice(0);

  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeStartedStudios();
  for (const stop of stops) await stop();
  folders.forEach((folder) => rmSync(folder, { recursive: true, force: true }));
}

export async function floorContentsOf(rig: ClusterRig): Promise<{ lines: string[]; agents: string[]; runs: string[] }> {
  const { client, url } = rig.floorRig;
  const [lines, agents, runs] = await Promise.all([listLines(client), listAgentDefinitions(client), listRuns(url)]);

  return { lines: lines.map(({ id }) => id), agents: agents.map(({ id }) => id), runs: runs.map(({ id }) => id) };
}

export function cellFilesOf(dir: string, experimentId: string): string[] {
  const cellsDir = join(dir, "experiments", experimentId, "cells");

  return existsSync(cellsDir) ? readdirSync(cellsDir, { recursive: true }).map(String).filter((name) => name.endsWith("cell.json")) : [];
}

export async function runCellToItsFrame(rig: ClusterRig, id: string): Promise<{ reply: Record<string, unknown>; cell: Record<string, unknown> }> {
  writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
  const reply = await runCellRequest(rig.client, id, { experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });

  return { reply, cell: await waitForCellFrame(rig.client, "alpha") };
}

export function errorSummaryOf(cell: Record<string, unknown>): { state: unknown; outcome: unknown; namesFloor: boolean } {
  return { state: cell.state, outcome: cell.outcome, namesFloor: typeof cell.reason === "string" && cell.reason.includes(CLUSTER_FLOOR_NAME) };
}

export async function serverAnsweringEmptyObjects(cleanups: Array<() => Promise<void>>): Promise<string> {
  const server: Server = createServer((request, response) => {
    request.resume();
    response.writeHead(HTTP_OK, { "content-type": "application/json" });
    response.end("{}");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));

  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
