// Starts a test run on the embedded floor: its run folder and picks, and the watch that pushes the run's state to the pages.
import { dirname } from "node:path";
import { bagOf, enforce } from "@re-cinq/floor-assembly-lines";
import { applyCollection } from "@re-cinq/floor-pipeline";
import { floorClientOf } from "./floor-client.js";
import { runFolderName } from "../test-run/folder-names.js";
import type { Permission } from "../protocol.js";
import { startingFloorRunState } from "../test-run/floor-run-state.js";
import type { TestLine } from "../test-run/test-line.js";
import type { ReplaySource, TestRunState } from "../test-run/test-run-state.js";
import type { FloorClient } from "@re-cinq/floor-client";
import type { Item } from "@re-cinq/floor-contracts";
import { fileNeedsOf } from "../test-run/replay-needs.js";
import type { StandInAnswer } from "../test-run/stand-in-report.js";
import { checkedReportOf, postFloorReport } from "./floor-report.js";
import { enforceNotJoined, startableOverlayFor, startFloorRun, subjectOf, withFilesStored } from "./floor-run-start.js";
import { watchFloorRun } from "./floor-run-watch.js";
import { rememberRun } from "./followed-run-memory.js";
import { readTestLine } from "./read-test-line.js";
import type { FollowedFloorRun, StudioContext } from "./requests.js";
import { createRunFolder, removeRunFolder } from "./test-run-folder.js";

type FloorConnection = NonNullable<StudioContext["floorConnection"]>;

export interface FloorTestStart {
  line: string;
  workspace: string;
  entered: Record<string, string>;
  permission: Permission;
  gitAndGh?: boolean;
}

export async function startFloorTestRun(context: StudioContext, floor: FloorConnection, { line, workspace, entered, permission, gitAndGh = false }: FloorTestStart): Promise<{ run: string; folder: string }> {
  const testLine = await readTestLine(context.collectionDir, line);
  const folder = await createRunFolder(workspace, runFolderName(line, new Date()));
  const { run, checkouts } = await startFloorRun(floor, { collectionDir: context.collectionDir, lineId: line, entered, hostKeys: context.hostKeys, env: studioEnvOf(context) })
    .then((started) => {
      enforceNotJoined(line, started, started.subject);

      return started;
    })
    .catch(removingFolder(folder));

  return followedStart(context, floor, { runId: run.id, startedAt: run.createdAt, line: testLine, folder, permission, gitAndGh, checkouts });
}

function studioEnvOf(context: StudioContext): NodeJS.ProcessEnv {
  return { ...process.env, ...context.runEnv };
}

export interface FloorTestReplay {
  run: string;
  from: TestRunState;
  visitIndex: number;
  permission: Permission;
  needs: Readonly<Record<string, string>>;
  answer?: StandInAnswer;
}

/** Starts a new run at the chosen visit's node, its bag the source run's start items and what the visits before it produced, each given need replacing the item of its name. */
export async function replayFloorTestRun(context: StudioContext, floor: FloorConnection, { run: sourceRun, from, visitIndex, permission, needs, answer }: FloorTestReplay): Promise<{ run: string; folder: string }> {
  const client = floorClientOf(floor);
  const source = await client.runs.get(sourceRun);

  enforce(source, `the floor has no run ${sourceRun}`);
  const { visits } = from;
  const { nodeId } = visits[visitIndex];
  const testLine = await readTestLine(context.collectionDir, from.lineId);
  const overlay = await startableOverlayFor({ collectionDir: context.collectionDir, lineId: from.lineId, hostKeys: context.hostKeys, env: studioEnvOf(context) });
  const startItems = await replayStartItemsOf(client, { line: testLine, sourceItems: source.run.startItems, before: visits.slice(0, visitIndex), nodeId, needs });

  await applyCollection(floor, overlay);
  const folder = await createRunFolder(dirname(from.folder), runFolderName(from.lineId, new Date()));
  const starting = startReplayNotJoined(client, from.lineId, replayStartOf(source.run.repo, startItems, nodeId), subjectOf(testLine, startItems));
  const { run } = await starting.catch(removingFolder(folder));
  const sourcePicks = context.picks.get(sourceRun);

  enforce(sourcePicks, `the studio has no picks for run ${sourceRun}`);

  return followedStart(context, floor, { runId: run.id, startedAt: run.createdAt, line: testLine, folder, permission, gitAndGh: sourcePicks.gitAndGh, checkouts: sourcePicks.checkouts, answering: answer && { nodeId, answer }, replaying: replayingOf(sourceRun, visits, visitIndex) });
}

interface ReplayItems {
  line: TestLine;
  sourceItems: Parameters<typeof bagOf>[0];
  before: TestRunState["visits"];
  nodeId: string;
  needs: Readonly<Record<string, string>>;
}

async function replayStartItemsOf(client: FloorClient, { line, sourceItems, before, nodeId, needs }: ReplayItems): Promise<Record<string, Item>> {
  const fileNeeds = fileNeedsOf(line, nodeId, needs);
  const needItems = Object.fromEntries(Object.entries(needs).map(([name, ref]): [string, Item] => [name, { kind: name in fileNeeds ? "file" : "value", ref, by: "start" }]));

  return { ...bagBeforeVisit(sourceItems, line, before), ...(await withFilesStored(client, needItems)) };
}

async function startReplayNotJoined(client: FloorClient, lineId: string, body: ReturnType<typeof replayStartOf>, subject: string) {
  const started = await client.lines.start(lineId, body);

  enforceNotJoined(lineId, started, subject);

  return started;
}

function replayStartOf(repo: string | null, startItems: Record<string, Item>, entry: string) {
  return { startItems, entry, ...(repo === null ? {} : { repo }) };
}

function replayingOf(sourceRun: string, visits: TestRunState["visits"], visitIndex: number): Replaying {
  const copied = visits.slice(0, visitIndex).map((visit) => ({ ...visit, copiedFrom: visit.copiedFrom ?? sourceRun }));

  const { id, label } = visits[visitIndex];

  enforce(label, "every floor visit has a label");

  return { replayOf: { run: sourceRun, visit: id, label }, copied };
}

function bagBeforeVisit(startItems: Parameters<typeof bagOf>[0], line: TestLine, earlier: TestRunState["visits"]): ReturnType<typeof bagOf> {
  const producing = earlier.map(({ id, station, report }) => ({ id, stationHash: station, report }));

  const { stations } = line;

  return bagOf(startItems, producing, (name) => stations.get(name)?.produces);
}

interface Answering {
  nodeId: string;
  answer: StandInAnswer;
}

interface Replaying {
  replayOf: ReplaySource;
  copied: TestRunState["visits"];
}

export interface FollowedStart {
  runId: string;
  startedAt: string;
  line: TestLine;
  folder: string;
  permission: Permission;
  gitAndGh: boolean;
  checkouts: Record<string, string>;
  answering?: Answering;
  replaying?: Replaying;
}

async function followedStart(context: StudioContext, floor: FloorConnection, start: FollowedStart): Promise<{ run: string; folder: string }> {
  const { runId, line, folder, permission, gitAndGh, checkouts, replaying } = start;

  void followStartedRun(context, floor, start);
  await rememberRun(context.collectionDir, folder, { runId, lineId: line.id, permission, gitAndGh, checkouts, replaying }).catch((cause: Error) => context.warn(`run ${runId} will not be followed after a restart: ${cause.message}`));

  return { run: runId, folder };
}

export function followStartedRun(context: StudioContext, floor: FloorConnection, { runId, startedAt, line, folder, permission, gitAndGh, checkouts, answering, replaying }: FollowedStart): Promise<void> {
  context.picks.set(runId, { root: folder, permission, gitAndGh, checkouts, checkoutOf: (url) => checkouts[url], ...(answering && { answeredHere: { nodeId: answering.nodeId, iteration: 1 } }) });

  return followFloorRun(context, floor, { runId, startedAt, line, folder, permission, answering, replaying });
}

function removingFolder(folder: string): (cause: Error) => Promise<never> {
  return async (cause) => {
    await removeRunFolder(folder);
    throw cause;
  };
}

function followFloorRun(context: StudioContext, floor: FloorConnection, { runId, startedAt, line, folder, permission, answering, replaying }: { runId: string; startedAt: string; line: TestLine; folder: string; permission: Permission; answering?: Answering; replaying?: Replaying }): Promise<void> {
  let pending = answering;

  const afterCopied = (state: TestRunState): TestRunState => ({ ...state, permission, ...(replaying ? { replayOf: replaying.replayOf, visits: [...replaying.copied, ...state.visits] } : {}) });

  const reportAnswerOnFirstOpenVisit = (state: TestRunState): void => {
    const open = pending && state.visits.find(({ nodeId, report }) => nodeId === pending?.nodeId && report === null);

    if (!pending || !open) return;
    const { answer } = pending;

    pending = undefined;
    const report = checkedReportOf(line, open.nodeId, answer);

    postFloorReport(floor, { run: runId, visit: open.id, report, files: answer.files }).catch((cause: Error) => onProblem(cause.message));
  };

  let shown!: () => void;
  const firstShown = new Promise<void>((resolve) => (shown = resolve));

  // The watch tells a state only after its first awaited frame, so `followed` exists by then.
  const show = (state: TestRunState): void => {
    followed.state = state;
    context.broadcast({ type: "test.changed", run: runId, state });
    reportAnswerOnFirstOpenVisit(state);
    shown();
  };

  const onProblem = (message: string): void => show({ ...followed.state, problem: message });
  const { stop } = watchFloorRun(floor, { runId, line, folder, copied: replaying?.copied }, { onState: (state) => show(afterCopied(state)), onProblem, onTurn: ({ visitId, line: turnLine, seq }) => context.broadcast({ type: "test.turn", run: runId, visit: visitId, seq, line: turnLine }) });
  const followed: FollowedFloorRun = { floor, stop, startedAt, state: afterCopied(startingFloorRunState({ line, folder })) };

  context.floorRuns.set(runId, followed);

  return firstShown;
}
