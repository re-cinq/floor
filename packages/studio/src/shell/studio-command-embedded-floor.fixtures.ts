import { existsSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import type { StationBody } from "@re-cinq/floor-contracts";
import { vi } from "vitest";
import { installFakeClaude, waitFor } from "../backend/embedded-agents.fixtures.js";
import { AGENT_STATION_BODY } from "../backend/embedded-floor.fixtures.js";
import { STORE_FOLDER } from "../backend/store-folder.js";
import { isolateConfigHome } from "../backend/config-home.fixtures.js";
import { collectionOnDisk } from "../backend/studio.fixtures.js";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { closeServer, listenOnLoopback } from "./loopback-server.js";
import { collected, printedExport, startedStudio, WAIT_MS } from "./studio-command.fixtures.js";

export const EMBEDDED_ARGUMENTS = ["--no-open", "--embedded-floor"];

export const stateFileIn = (dir: string): string => join(dir, STORE_FOLDER, "floor-state.json");

export const floorEnvPathIn = (dir: string): string => join(dir, STORE_FOLDER, "floor.env");

// A change event without tags is merely a real way to make the floor answer the agents' registration with 500.
export const SNAPSHOT_WITH_TAGLESS_CHANGE_EVENT = JSON.stringify({
  events: { events: [{ name: "agent_definition.changed", payload: {} }], lastId: 1 },
  blobs: { blobs: { $map: [] } },
  records: { trails: { $map: [] } },
  definitions: { histories: { $map: [] } },
  runs: { runs: [], visits: [] },
  journal: { rowsByRun: {} },
  clusters: { clusters: [], holdings: [] },
});

export const ANSWER_TEXT = "# Answer";

export const ANSWER_STATION: StationBody = { ...AGENT_STATION_BODY, produces: [{ name: "answer", kind: "file", path: "out/answer.md" }] };

const LINGER_MS = 6000;
const answeringClaudes: string[] = [];

export function installAnswerWritingClaude(): void {
  answeringClaudes.push(installFakeClaude(LINGER_MS, ANSWER_TEXT));
}

export function removeAnswerWritingClaudes(): void {
  vi.unstubAllEnvs();
  answeringClaudes.splice(0).forEach((scratch) => rmSync(scratch, { recursive: true, force: true }));
}

export function waitForLingeringClaude(dir: string): Promise<void> {
  const agentsFolder = join(dir, STORE_FOLDER, "agents");

  return waitFor("the lingering claude", () => readdirSync(agentsFolder).some((visitId) => existsSync(join(agentsFolder, visitId, "pid"))));
}

export async function startedEmbedded(dir: string = collectionOnDisk(WORKER_COLLECTION), extraArguments: string[] = []) {
  const { err, shell } = collected();

  isolateConfigHome();
  const started = await startedStudio([dir, ...EMBEDDED_ARGUMENTS, ...extraArguments], shell);

  return { ...started, dir, err };
}

export function printedFloor(dir: string): { url: string; token: string } {
  return { url: printedExport(dir, "FLOOR_API_URL") ?? "missing", token: printedExport(dir, "FLOOR_SERVICE_TOKEN") ?? "missing" };
}

export function claimOn(floor: { url: string; token: string }, token: string = floor.token): Promise<Response> {
  return fetch(`${floor.url}/events/claim`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ tags: ["station:builder"], limit: 10 }),
    signal: AbortSignal.timeout(WAIT_MS),
  });
}

export async function liveClusterIds(floor: { url: string }): Promise<string[]> {
  const version = (await (await fetch(`${floor.url}/version`, { signal: AbortSignal.timeout(WAIT_MS) })).json()) as { clusters: { id: string }[] };

  return version.clusters.map(({ id }) => id);
}

export async function connectFailureOf(floor: { url: string; token: string }): Promise<string | undefined> {
  return claimOn(floor).then(
    () => "answered",
    (cause: Error & { cause?: NodeJS.ErrnoException }) => cause.cause?.code,
  );
}

export async function canListenOn(port: number): Promise<boolean> {
  const rebinder = createServer();

  const listening = await listenOnLoopback(rebinder, port).then(() => true, () => false);

  await closeServer(rebinder);

  return listening;
}
