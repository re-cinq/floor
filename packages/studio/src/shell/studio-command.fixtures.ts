import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { parseEnv } from "node:util";
import { vi } from "vitest";
import { SERVICE_LINE_COLLECTION } from "../backend/test-run.fixtures.js";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { STORE_FOLDER } from "../backend/store-folder.js";
import { collectionOnDisk, openClient, type Client } from "../backend/studio.fixtures.js";
import type { ServerFrame } from "../protocol.js";
import { closeServer, listenOnLoopback } from "./loopback-server.js";
import { studioCommand, type RunningStudio, type Shell } from "./studio-command.js";

export const WAIT_MS = 5000;
export const running: RunningStudio[] = [];

export async function closeStarted(holders: Server[]): Promise<void> {
  await Promise.all([...running.splice(0).map((studio) => studio.close()), ...holders.splice(0).map(closeServer)]);
}

export async function heldPort(holders: Server[]): Promise<number> {
  const holder = createServer();

  holders.push(holder);

  return listenOnLoopback(holder, 0);
}

const listeningServers = (): number => process.getActiveResourcesInfo().filter((resource) => resource === "TCPServerWrap").length;

const SETTLE_MS = 50;

export async function settledServerCount(): Promise<number> {
  await new Promise((settled) => setTimeout(settled, SETTLE_MS));

  return listeningServers();
}

export function serversClosedTo(count: number): Promise<boolean> {
  return vi.waitFor(() => listeningServers() <= count || Promise.reject(new Error("servers still listening"))).catch(() => false);
}

export async function startedStudio(argv: string[], shell: Shell) {
  const outcome = await studioCommand(argv, shell);

  if (!("running" in outcome)) throw new Error("the studio did not start");
  running.push(outcome.running);
  const { hash, origin } = new URL(outcome.running.pageUrl);

  return { running: outcome.running, origin, fragment: new URLSearchParams(hash.slice(1)) };
}

export function collected() {
  const out: string[] = [];
  const err: string[] = [];

  return { out, err, shell: { out: (line: string) => out.push(line), err: (line: string) => err.push(line), pageDir: join(tmpdir(), "no-built-page-here"), openBrowser: () => undefined, pageWaitMs: 3000 } };
}

export async function waitingServiceRun(client: Pick<Client, "send" | "nextOfType">) {
  client.send({ id: "t1", type: "test.start", line: "service-line", workspace: mkdtempSync(join(tmpdir(), "floor-studio-workspace-")), entered: {}, permission: "acceptEdits" });
  let changed = await client.nextOfType("test.changed");

  while (changed.state.status !== "waiting") changed = await client.nextOfType("test.changed");

  const [visit] = changed.state.visits;

  return { run: changed.run, visit };
}

export async function waitingServiceVisitId(client: Pick<Client, "send" | "nextOfType">): Promise<string | undefined> {
  return (await waitingServiceRun(client)).visit.floorVisitId;
}

export function printedExport(collectionDir: string, name: string): string | undefined {
  return parseEnv(readFileSync(join(collectionDir, STORE_FOLDER, "floor.env"), "utf8"))[name];
}

export async function floorConnectionAnswer({ fragment, origin }: { fragment: URLSearchParams; origin: string }): Promise<ServerFrame> {
  const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });

  await client.next();
  client.send({ id: "c1", type: "floor.connection" });

  return client.next();
}

export async function waitingServiceVisit(collection: readonly CollectionFile[] = SERVICE_LINE_COLLECTION) {
  const { shell } = collected();
  const collectionDir = collectionOnDisk(collection);
  const { fragment, origin } = await startedStudio([collectionDir, "--no-open"], shell);
  const client = recordingClient(await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin }));
  const { run, visit } = await waitingServiceRun(client);
  const visitId = visit.floorVisitId;
  const floorUrl = printedExport(collectionDir, "FLOOR_API_URL");
  const floorToken = printedExport(collectionDir, "FLOOR_SERVICE_TOKEN") ?? "missing";
  const claimStationBuilder = (headers: Record<string, string>) =>
    fetch(`${floorUrl}/events/claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${floorToken}`, "content-type": "application/json", ...headers },
      body: JSON.stringify({ tags: ["station:builder"], limit: 10 }),
      signal: AbortSignal.timeout(WAIT_MS),
    });

  return { client, claimStationBuilder, collectionDir, visitId, run, buildVisit: visit.id, floorUrl, floorToken };
}

export function recordingClient(client: Client) {
  const frames: ServerFrame[] = [];

  const next = async () => {
    const frame = await client.next();

    frames.push(frame);

    return frame;
  };

  const nextOfType = async <Type extends ServerFrame["type"]>(type: Type): Promise<Extract<ServerFrame, { type: Type }>> => {
    const frame = await next();

    return frame.type === type ? (frame as Extract<ServerFrame, { type: Type }>) : nextOfType(type);
  };

  return { frames, send: client.send, next, nextOfType };
}

export async function resultOf(client: Pick<Client, "nextOfType">, id: string): Promise<unknown> {
  const frame = await client.nextOfType("result");

  return frame.id === id ? frame.result : resultOf(client, id);
}

export async function buildOutcomeOf(client: Pick<Client, "send" | "nextOfType">, run: string) {
  client.send({ id: "read-build", type: "test.read", run });
  const { visits } = (await resultOf(client, "read-build")) as { visits: { report: { outcome: string } | null }[] };
  const [buildVisit] = visits;

  return buildVisit.report?.outcome;
}

export function postBuilderReport(floorUrl: string | undefined, floorToken: string, visitId: string, outcome: string) {
  return postReported(floorUrl, floorToken, { visitId, worker: "station:builder", report: { outcome } });
}

export function postUnnamedWorkerReport(floorUrl: string | undefined, floorToken: string, visitId: string, outcome: string) {
  return postReported(floorUrl, floorToken, { visitId, report: { outcome } });
}

function postReported(floorUrl: string | undefined, floorToken: string, payload: { visitId: string; worker?: string; report: object }) {
  return fetch(`${floorUrl}/events`, {
    method: "POST",
    headers: { authorization: `Bearer ${floorToken}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "station_run.reported", payload, dedupeKey: `station_run.reported:${payload.visitId}` }),
    signal: AbortSignal.timeout(WAIT_MS),
  });
}

export function postBuilderBlob(floorUrl: string | undefined, floorToken: string, text: string) {
  return fetch(`${floorUrl}/blobs`, {
    method: "POST",
    headers: { authorization: `Bearer ${floorToken}`, "content-type": "text/plain" },
    body: text,
    signal: AbortSignal.timeout(WAIT_MS),
  });
}

export function postBuilderProduced(floorUrl: string | undefined, floorToken: string, visitId: string, produced: Record<string, string>) {
  return fetch(`${floorUrl}/events`, {
    method: "POST",
    headers: { authorization: `Bearer ${floorToken}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "station_run.reported", payload: { visitId, worker: "station:builder", report: { outcome: "success", produced } }, dedupeKey: `station_run.reported:${visitId}` }),
    signal: AbortSignal.timeout(WAIT_MS),
  });
}

const SETTLE_ATTEMPTS = 50;
const SETTLE_POLL_MS = 100;

export async function recordedAnswerOf(client: Pick<Client, "send" | "nextOfType">, run: string, visit: string) {
  const readRun = async (attempt: number): Promise<{ folder: string; status: string }> => {
    client.send({ id: `settle-${attempt}`, type: "test.read", run });
    const state = (await resultOf(client, `settle-${attempt}`)) as { folder: string; status: string };

    if (state.status === "settled" || attempt >= SETTLE_ATTEMPTS) return state;
    await new Promise((wait) => setTimeout(wait, SETTLE_POLL_MS));

    return readRun(attempt + 1);
  };

  const { folder } = await readRun(0);

  type Stated = { mode?: string; worker?: string };
  const record = JSON.parse(readFileSync(join(folder, "visits", visit, "visit.json"), "utf8")) as Stated;
  const entries = readFileSync(join(folder, "timeline.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Stated & { type: string; visit?: string });
  const reported = entries.find((entry) => entry.type === "visit_reported" && entry.visit === visit);

  return { record: { mode: record.mode, worker: record.worker }, reportedWorker: reported?.worker };
}
