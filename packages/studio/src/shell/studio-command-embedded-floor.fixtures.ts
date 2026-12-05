import { createServer } from "node:http";
import { join } from "node:path";
import { STORE_FOLDER } from "../backend/store-folder.js";
import { collectionOnDisk } from "../backend/studio.fixtures.js";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { closeServer, listenOnLoopback } from "./loopback-server.js";
import { collected, printedExport, startedStudio, WAIT_MS } from "./studio-command.fixtures.js";

export const EMBEDDED_ARGUMENTS = ["--no-open", "--embedded-floor"];

export const stateFileIn = (dir: string): string => join(dir, STORE_FOLDER, "floor-state.json");

export const floorEnvPathIn = (dir: string): string => join(dir, STORE_FOLDER, "floor.env");

export async function startedEmbedded(dir: string = collectionOnDisk(WORKER_COLLECTION), extraArguments: string[] = []) {
  const { err, shell } = collected();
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
