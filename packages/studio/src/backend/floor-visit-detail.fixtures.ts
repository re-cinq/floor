import { enforce } from "@re-cinq/floor-assembly-lines";
import { createFloorClient, createVisitClient, serviceToken, visitToken, type LineBody, type StationBody, type VisitView } from "@re-cinq/floor-client";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { vi } from "vitest";
import type { TestLine } from "../test-run/test-line.js";
import type { EmbeddedFloor } from "./embedded-floor.js";
import { AGENT_LINE_BODY, AGENT_STATION_BODY, postJson, SERVICE_TOKEN, startAgentRun, visitsOf } from "./embedded-floor.fixtures.js";

const WAIT_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 5000;

export const NOTE = "remember the milk";
export const MISSING_REF = "sha256-0000000000000000000000000000000000000000000000000000000000000000";

export const READING_STATION: StationBody & { id: string } = { id: "reader", kind: "service", outcomes: ["success"], needs: [{ name: "note", kind: "value" }, { name: "doc", kind: "file" }], produces: [] };
export const READING_LINE: LineBody & { id: string } = {
  id: "reading",
  entry: "work",
  exit: "done",
  args: { note: { kind: "value" }, doc: { kind: "file" } },
  nodes: [{ id: "work", station: "reader" }, { id: "done" }],
  edges: [{ from: "work", to: "done", on: "success" }],
};

function testLineOf(line: LineBody & { id: string }, station: StationBody & { id: string }): TestLine {
  return { id: line.id, body: line, stations: new Map([[station.id, station]]) };
}

export const READING_TEST_LINE = testLineOf(READING_LINE, READING_STATION);
export const AGENT_TEST_LINE = testLineOf({ id: "agent-line", ...AGENT_LINE_BODY }, { id: "worker", ...AGENT_STATION_BODY });

export function accessOf(floor: EmbeddedFloor): { url: string; token: string } {
  return { url: floor.url, token: SERVICE_TOKEN };
}

export function openVisitOf(floor: EmbeddedFloor, runId: string): Promise<VisitView> {
  return vi.waitFor(
    async () => {
      const [visit] = await visitsOf(floor, runId);

      enforce(visit, `still waiting for the visit of run ${runId}`);

      return visit;
    },
    { timeout: WAIT_TIMEOUT_MS },
  );
}

export async function startReadingRun(floor: EmbeddedFloor, docRef: string): Promise<VisitView> {
  await postJson(floor, "/stations", READING_STATION);
  await postJson(floor, "/assembly-lines", READING_LINE);
  const startItems = { note: { kind: "value", ref: NOTE, by: "test" }, doc: { kind: "file", ref: docRef, by: "test" } };
  const started = await postJson<{ run: { id: string } }>(floor, `/assembly-lines/${READING_LINE.id}/start`, { startItems });

  return openVisitOf(floor, started.run.id);
}

export async function startReadingRunWith(floor: EmbeddedFloor, doc: Buffer): Promise<{ visit: VisitView; docRef: string }> {
  const { hash: docRef } = await serviceClientOf(floor).blobs.put(doc);

  return { visit: await startReadingRun(floor, docRef), docRef };
}

export async function reportSuccess(floor: EmbeddedFloor, { id, runId }: VisitView): Promise<void> {
  await postJson(floor, "/events", { name: "station_run.reported", payload: { visitId: id, report: { outcome: "success" } }, runId });

  await vi.waitFor(async () => enforce((await visitsOf(floor, runId)).find((visit) => visit.id === id)?.report, `still waiting for visit ${id} to report`), { timeout: WAIT_TIMEOUT_MS });
}

export async function startStreamedAgentVisit(floor: EmbeddedFloor, lines: object[]): Promise<VisitView> {
  const visit = await startAgentVisit(floor);

  await streamToSink(floor, visit.id, lines);

  return visit;
}

const NOTES_PRODUCES: StationBody["produces"] = [{ name: "notes", kind: "file", path: "notes.md" }];

export const NOTES_TEST_LINE = testLineOf({ id: "agent-line", ...AGENT_LINE_BODY }, { id: "worker", ...AGENT_STATION_BODY, produces: NOTES_PRODUCES });

/** An agent visit that reported success with `notes` stored as a blob of `text`. */
export async function startVisitProducingNotes(floor: EmbeddedFloor, text: string): Promise<{ visit: VisitView; notesRef: string }> {
  const visit = await openVisitOf(floor, await startAgentRun(floor, SERVICE_TOKEN, { ...AGENT_STATION_BODY, produces: NOTES_PRODUCES }));
  const { hash: notesRef } = await serviceClientOf(floor).blobs.put(Buffer.from(text));

  await postJson(floor, "/events", { name: "station_run.reported", payload: { visitId: visit.id, report: { outcome: "success", produced: { notes: notesRef } } }, runId: visit.runId });
  await vi.waitFor(async () => enforce((await visitsOf(floor, visit.runId)).find(({ id }) => id === visit.id)?.report, `still waiting for visit ${visit.id} to report`), { timeout: WAIT_TIMEOUT_MS });

  return { visit, notesRef };
}

export function stdoutLinesOf(streamed: object[]): { stream: string; text: string }[] {
  return streamed.map((line) => ({ stream: "stdout", text: JSON.stringify(line) }));
}

async function startAgentVisit(floor: EmbeddedFloor): Promise<VisitView> {
  return openVisitOf(floor, await startAgentRun(floor));
}

async function streamToSink(floor: EmbeddedFloor, visitId: string, lines: object[]): Promise<void> {
  const outcome = await serviceClientOf(floor).stationRuns.brief(visitId);

  enforce(outcome.kind === "brief", `visit ${visitId} gave no brief`);
  const visit = createVisitClient({ url: floor.url, token: visitToken(outcome.brief.token), visitId });

  for (const line of lines) await visit.sink(line);
}

export interface CountingRelay {
  url: string;
  turnPageReads: () => number;
  stop: () => Promise<void>;
}

export async function startCountingRelay(floorUrl: string): Promise<CountingRelay> {
  let turnPageReads = 0;
  const relay = createServer((request, response) => {
    if (request.method === "GET" && /^\/station-runs\/[^/]+\/records\?.*kind=turn/.test(request.url ?? "")) turnPageReads += 1;
    void forwardGet(floorUrl, request, response);
  });

  await new Promise<void>((listening) => relay.listen(0, "127.0.0.1", listening));

  return {
    url: `http://127.0.0.1:${(relay.address() as AddressInfo).port}`,
    turnPageReads: () => turnPageReads,
    stop: () => new Promise<void>((closed) => relay.close(() => closed())),
  };
}

async function forwardGet(floorUrl: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const answer = await fetch(`${floorUrl}${request.url ?? "/"}`, {
    method: request.method,
    headers: { authorization: request.headers.authorization ?? "" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  response.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/json" });
  response.end(Buffer.from(await answer.arrayBuffer()));
}

function serviceClientOf(floor: EmbeddedFloor): ReturnType<typeof createFloorClient> {
  return createFloorClient({ url: floor.url, token: serviceToken(SERVICE_TOKEN) });
}
