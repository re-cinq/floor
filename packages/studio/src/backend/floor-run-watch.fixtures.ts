import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, vi } from "vitest";
import type { TestLine } from "../test-run/test-line.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import type { EmbeddedFloor } from "./embedded-floor.js";
import { AGENT_LINE_BODY, AGENT_STATION_BODY, call, postJson, SERVICE_TOKEN, startAgentRun, startFloorIn, visitsOf } from "./embedded-floor.fixtures.js";
import { floorClientOf } from "./floor-client.js";
import { readFloorVisitDetail } from "./floor-visit-detail.js";
import { watchFloorRun } from "./floor-run-watch.js";

export const RUN_FOLDER = "/runs/agent-line-20261205-100000";
export const UNKNOWN_RUN_ID = "00000000-0000-4000-8000-000000000000";
export const QUIET_MS = 600;

export const stayQuiet = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, QUIET_MS));

export const agentLine: TestLine = { id: "agent-line", body: AGENT_LINE_BODY, stations: new Map([["worker", AGENT_STATION_BODY]]) };
export const lineWithoutWork: TestLine = { ...agentLine, body: { ...AGENT_LINE_BODY, nodes: [{ id: "done" }] } };

const floors: EmbeddedFloor[] = [];
const folders: string[] = [];
const watches: Array<{ stop: () => void }> = [];

export interface Watching {
  states: TestRunState[];
  problems: string[];
  turns: ToldTurn[];
  stop: () => void;
  ended: Promise<void>;
}

export interface WatchedRun {
  floor: EmbeddedFloor;
  runId: string;
  watch: Watching;
}

export async function startTempFloor(): Promise<EmbeddedFloor> {
  const stateFolder = await mkdtemp(path.join(tmpdir(), "floor-run-watch-"));
  const floor = await startFloorIn(stateFolder);
  folders.push(stateFolder);
  floors.push(floor);

  return floor;
}

export async function cleanUpFloors(): Promise<void> {
  watches.splice(0).forEach(({ stop }) => stop());
  await Promise.all(floors.splice(0).map((floor) => floor.stop().catch(() => undefined)));
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
}

interface WatchingOptions {
  line?: TestLine;
  token?: string;
  onState?: (state: TestRunState) => void;
  onProblem?: (message: string) => void;
}

export interface ToldTurn {
  visitId: string;
  line: string;
  seq: number;
}

export function watching(floor: { url: string }, runId: string, options: WatchingOptions = {}): Watching {
  const states: TestRunState[] = [];
  const problems: string[] = [];
  const turns: ToldTurn[] = [];
  const watch = watchFloorRun(
    { url: floor.url, token: options.token ?? SERVICE_TOKEN },
    { runId, line: options.line ?? agentLine, folder: RUN_FOLDER },
    {
      onState: (state) => {
        states.push(state);
        options.onState?.(state);
      },
      onProblem: (message) => {
        problems.push(message);
        options.onProblem?.(message);
      },
      onTurn: (turn: ToldTurn) => turns.push(turn),
    },
  );
  watches.push(watch);

  return { states, problems, turns, ...watch };
}

const visitsShown = (state?: TestRunState): number => state?.visits.length ?? 0;

export async function startedWatch(): Promise<WatchedRun> {
  const floor = await startTempFloor();
  const runId = await startAgentRun(floor);
  const watch = watching(floor, runId);
  await vi.waitFor(() => expect(visitsShown(watch.states.at(-1))).toBeGreaterThan(0));

  return { floor, runId, watch };
}

export async function endedAfter(act: (run: WatchedRun) => Promise<unknown>): Promise<Watching> {
  const run = await startedWatch();
  await act(run);
  await run.watch.ended;

  return run.watch;
}

export async function endedWatch(floor: { url: string }, runId: string, token?: string): Promise<Pick<Watching, "problems" | "states">> {
  const { problems, states, ended } = watching(floor, runId, { token });
  await ended;

  return { problems, states };
}

export async function problemsOf(floor: EmbeddedFloor, runId: string, line: TestLine): Promise<{ problems: string[]; visitsShown: number }> {
  const { problems, states, stop, ended } = watching(floor, runId, { line });
  await vi.waitFor(() => expect(problems).not.toEqual([]));
  stop();
  await ended;

  return { problems: [...new Set(problems)], visitsShown: states.flatMap(({ visits }) => visits).length };
}

export async function problemsAfterStateThrows(floor: EmbeddedFloor, runId: string, message: string): Promise<{ problems: string[]; lastStatus?: string }> {
  let calls = 0;
  const { problems, states, ended } = watching(floor, runId, {
    onState: () => {
      if (calls++ === 0) throw new Error(message);
    },
  });
  await vi.waitFor(() => expect(problems).not.toEqual([]));
  await reportOpenVisit({ floor, runId });
  await ended;

  return { problems: [...new Set(problems)], lastStatus: states.at(-1)?.status };
}

export async function endedAfterProblemThrows(floor: { url: string }, runId: string, message: string): Promise<{ ended: "resolved" | "rejected" }> {
  const { ended } = watching(floor, runId, {
    onProblem: () => {
      throw new Error(message);
    },
  });

  return ended.then(
    () => ({ ended: "resolved" }),
    () => ({ ended: "rejected" }),
  );
}

export async function openVisitId(floor: EmbeddedFloor, runId: string): Promise<string> {
  return vi.waitFor(async () => {
    const [visit] = (await visitsOf(floor, runId)).filter(({ finishedAt }) => finishedAt === null);
    expect(visit).toBeDefined();

    return visit!.id;
  });
}

export async function reportOpenVisit({ floor, runId }: Pick<WatchedRun, "floor" | "runId">): Promise<unknown> {
  return reportVisit(floor, runId, await openVisitId(floor, runId));
}

function reportVisit(floor: EmbeddedFloor, runId: string, visitId: string): Promise<unknown> {
  return postJson(floor, "/events", { name: "station_run.reported", runId, payload: { visitId, worker: "station:worker", report: { outcome: "success" } } });
}

export function cancelRun({ floor, runId }: Pick<WatchedRun, "floor" | "runId">): Promise<unknown> {
  return postJson(floor, `/assembly-runs/${runId}/cancel`, { reason: "stopped by the test" });
}

export async function reportAfterRecords({ floor, runId }: Pick<WatchedRun, "floor" | "runId">, count: number): Promise<unknown> {
  const visitId = await openVisitId(floor, runId);
  const records = [...Array(count).keys()].map((index) => ({ kind: "log", body: { line: `line ${index}` }, occurredAt: RECORD_TIME }));
  await postRecords(floor, visitId, records);

  return reportVisit(floor, runId, visitId);
}

const RECORD_TIME = "2026-12-05T10:00:00.000Z";

function postRecords(floor: EmbeddedFloor, visitId: string, records: unknown[]): Promise<unknown> {
  return call(floor, `/station-runs/${visitId}/records`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ records }) }, SERVICE_TOKEN);
}

export async function transcriptLinesOf({ floor, runId }: Pick<WatchedRun, "floor" | "runId">, visitId: string): Promise<string[]> {
  const detail = await readFloorVisitDetail({ url: floor.url, token: SERVICE_TOKEN }, { runId, visitId, line: agentLine });

  return (detail.transcript ?? []).map(({ text }) => text);
}

export async function turnSeqsOf({ floor }: Pick<WatchedRun, "floor">, visitId: string): Promise<number[]> {
  const page = await floorClientOf({ url: floor.url, token: SERVICE_TOKEN }).stationRuns.records(visitId, { kind: "turn", since: 0 });

  return page.items.map(({ seq }) => seq);
}

export async function turnLinesOf({ floor }: Pick<WatchedRun, "floor">, visitId: string): Promise<string[]> {
  const page = await floorClientOf({ url: floor.url, token: SERVICE_TOKEN }).stationRuns.records(visitId, { kind: "turn", since: 0 });

  return page.items.map(({ body }) => JSON.stringify(body));
}

export async function postLog({ floor, runId }: Pick<WatchedRun, "floor" | "runId">, body: unknown): Promise<void> {
  const visitId = await openVisitId(floor, runId);
  await postRecords(floor, visitId, [{ kind: "log", body, occurredAt: RECORD_TIME }]);
}

export async function postTurn({ floor, runId }: Pick<WatchedRun, "floor" | "runId">, body: unknown): Promise<string> {
  const visitId = await openVisitId(floor, runId);
  await postTurnOn(floor, visitId, body);

  return visitId;
}

export function postTurnOn(floor: EmbeddedFloor, visitId: string, body: unknown): Promise<unknown> {
  return postRecords(floor, visitId, [{ kind: "turn", body, occurredAt: RECORD_TIME }]);
}
