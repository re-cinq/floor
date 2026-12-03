import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NeedSpec } from "@re-cinq/floor-contracts";
import type { ZodType } from "zod";
import { serviceLine } from "../test-run/test-run.fixtures.js";
import type { TestRun, VisitState } from "../test-run/test-visit.js";
import { createBlobStore } from "../test-floor/blob-store.js";
import { createDispatchQueue } from "../test-floor/dispatch-queue.js";
import { createVisitTokens } from "../test-floor/visit-tokens.js";
import { type FloorVisits, startTestFloor, type TestFloor, type TestFloorOptions } from "./test-floor-server.js";

export const SERVICE_TOKEN = "floor-token";
export const FLOOR_NOW = new Date("2026-01-01T00:00:00Z");
export const WAITING_VISIT_ID = "123e4567-e89b-42d3-a456-426614174000";
export const RUN_ID = "service-line-20261202-100000";
const NO_RUN_FOLDER = "";
const TOKEN_WIDTH = 8;
const REQUEST_TIMEOUT_MS = 2000;
const CALL_TIMEOUT_MS = 5000;

export const answerOf = async (response: Response): Promise<{ status: number; contentType: string | null; body: unknown }> => ({
  status: response.status,
  contentType: response.headers.get("content-type"),
  body: (await response.json()) as unknown,
});

export const valueNeed: NeedSpec = { name: "release", kind: "value" };

export const runNeeding = (...needs: NeedSpec[]): TestRun => ({
  line: { ...serviceLine, stations: new Map([["publisher", { kind: "service", outcomes: ["success"], needs, produces: [] }]]) },
  startItems: {},
  visits: [],
});

export const run = runNeeding(valueNeed);
export const draftRun = runNeeding({ name: "draft", kind: "file" });

export const waitingVisit: VisitState = {
  id: "001-publish-1",
  kind: "service",
  floorVisitId: WAITING_VISIT_ID,
  nodeId: "publish",
  iteration: 1,
  station: "publisher",
  report: null,
  needs: { release: "v1.2" },
  openedAt: "2026-12-02T10:00:00.000Z",
};

export function visitsKnowing(knownRun: TestRun, ...visits: VisitState[]): FloorVisits {
  return {
    visitOf: (floorVisitId) => {
      const visit = visits.find((candidate) => candidate.floorVisitId === floorVisitId);

      return visit && { run: knownRun, runId: RUN_ID, runFolder: NO_RUN_FOLDER, permission: "acceptEdits", visit, ended: visit.report !== null };
    },
  };
}

export function visitsOfStoppedRun(knownRun: TestRun, ...visits: VisitState[]): FloorVisits {
  const known = visitsKnowing(knownRun, ...visits);

  return {
    visitOf: (floorVisitId) => {
      const found = known.visitOf(floorVisitId);

      return found && { ...found, ended: true };
    },
  };
}

export const knownVisits = visitsKnowing(run, waitingVisit);

export function visitsChangingTo(before: FloorVisits, after: FloorVisits): { visits: FloorVisits; change: () => void } {
  let hasChanged = false;

  return {
    visits: { visitOf: (floorVisitId) => (hasChanged ? after : before).visitOf(floorVisitId) },
    change: () => {
      hasChanged = true;
    },
  };
}

export function briefWith(floor: { url: string }, token: string, visitId: string = WAITING_VISIT_ID): Promise<Response> {
  return fetch(`${floor.url}/station-runs/${visitId}/brief`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

export function postWith(url: string, path: string, token: string, body: unknown): Promise<Response> {
  return fetch(`${url}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
}

export const visitTokenOf = async (floor: { url: string }, visitId: string = WAITING_VISIT_ID): Promise<string> =>
  ((await (await briefWith(floor, SERVICE_TOKEN, visitId)).json()) as { token: string }).token;

export const visitsWithSecond = (floorVisitId: string): FloorVisits => visitsKnowing(run, waitingVisit, { ...waitingVisit, id: "002-publish-1", floorVisitId });

export const noVisitAnswer = (visitId: string): { status: number; contentType: string; body: unknown } => ({
  status: 404,
  contentType: "application/problem+json",
  body: { type: "about:blank", title: "Not Found", status: 404, detail: `no visit "${visitId}"` },
});

export interface FloorHarness {
  start(overrides?: Partial<TestFloorOptions>): Promise<TestFloor>;
  optionsWith(overrides?: Partial<TestFloorOptions>): Promise<TestFloorOptions>;
  tempFolder(prefix: string): Promise<string>;
  cleanUp(): Promise<void>;
}

export function floorHarness(): FloorHarness {
  const floors: TestFloor[] = [];
  const folders: string[] = [];

  const tempFolder = async (prefix: string): Promise<string> => {
    const folder = await mkdtemp(join(tmpdir(), prefix));

    folders.push(folder);

    return folder;
  };

  const optionsWith = async (overrides: Partial<TestFloorOptions> = {}): Promise<TestFloorOptions> => ({
    ...defaultOptions(await tempFolder("test-floor-blobs-")),
    ...overrides,
  });

  return {
    start: async (overrides) => {
      const floor = await startTestFloor(await optionsWith(overrides));

      floors.push(floor);

      return floor;
    },
    optionsWith,
    tempFolder,
    cleanUp: async () => {
      await Promise.all(floors.splice(0).map((floor) => floor.close()));
      await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
    },
  };
}

const defaultOptions = (blobFolder: string): TestFloorOptions => ({
  port: 0,
  token: SERVICE_TOKEN,
  queue: createDispatchQueue(() => FLOOR_NOW),
  visits: { visitOf: () => undefined },
  tokens: createVisitTokens(countingTokens()),
  blobs: createBlobStore(blobFolder),
  dispatchChanged: () => undefined,
  reportFromWorker: async () => undefined,
  startFromVisit: async () => {
    throw new Error("no run to start");
  },
});

function countingTokens(): () => string {
  let minted = 0;

  return () => String(minted++).padStart(TOKEN_WIDTH, "0");
}

export const BEARER = { authorization: `Bearer ${SERVICE_TOKEN}` };
export const SHOUT_CLAIM = JSON.stringify({ tags: ["station:shout"], limit: 10 });

export function claimResponseOf(url: string, payload: string, query = ""): Promise<Response> {
  return fetch(`${url}/events/claim${query}`, {
    method: "POST",
    headers: { ...BEARER, "content-type": "application/json" },
    body: payload,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
}

export async function claimedOf(url: string): Promise<Array<{ id: string }>> {
  return (await (await claimResponseOf(url, SHOUT_CLAIM)).json()) as Array<{ id: string }>;
}

export function failResponseOf(url: string, id: string, payload: string): Promise<Response> {
  return fetch(`${url}/events/${id}/fail`, {
    method: "POST",
    headers: { ...BEARER, "content-type": "application/json" },
    body: payload,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
}

export function errorsOf(schema: ZodType, body: unknown): string[] {
  const parsed = schema.safeParse(body);
  const issues = parsed.success ? [] : parsed.error.issues;

  return issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}
