// The requests that start, answer for, cancel and read a local test run of a whole line; its `test.changed` frames come from the session.
import { readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { FolderListing } from "../folder-listing.js";
import type { Request, VisitDetail } from "../protocol.js";
import type { FollowedFloorRun, Handler, StudioContext } from "./requests.js";
import { enforceNotReported, enforceVisitIn, type TestRunState } from "../test-run/test-run-state.js";
import { replayRefusalOf } from "../test-run/replay-walk.js";
import { enforceNeedsDeclared, fileNeedsOf } from "../test-run/replay-needs.js";
import { testPreviewOf } from "../test-run/test-preview.js";
import { whoAnswersOf } from "../test-run/who-answers.js";
import { readCollectionView } from "./read-collection-view.js";
import { pastTestRuns } from "./past-test-runs.js";
import { readPastRun } from "./past-test-run-state.js";
import { rememberLastTest } from "./last-tests.js";
import { enforceAbsolute, isFolder } from "./test-run-folder.js";
import { readTestLine } from "./read-test-line.js";
import { readFloorVisitDetail } from "./floor-visit-detail.js";
import { readRunSummary } from "./test-run-timeline.js";
import { SNAPSHOT_FOLDER, snapshotPathsIn } from "./test-run-snapshot.js";
import { visitDetailOf } from "../test-run/visit-detail.js";
import { answerActionsOf, type ReportAction } from "../test-run/stand-in-actions.js";
import { readVisitGiven, readVisitNext, readVisitPrompt, readVisitTranscript } from "./test-run-visit-files.js";
import type { TestLine } from "../test-run/test-line.js";
import { replayFloorTestRun, startFloorTestRun, type FloorTestStart } from "./floor-test-start.js";
import { replayTestRun } from "./test-run-replay.js";
import { startTestRun, type TestRunSession } from "./test-run-session.js";
import { enforceNeedFilesOnDisk } from "./test-run-supplied-files.js";
import { cancelFloorRun, floorClientOf } from "./floor-client.js";
import { answeredVisitsOf, type SentEvent } from "../test-run/event-answer.js";
import type { VisitState } from "../test-run/test-visit.js";
import { checkedReportOf, postFloorReport } from "./floor-report.js";

export type TestStartRequest = Extract<Request, { type: "test.start" }>;
export type TestReplayRequest = Extract<Request, { type: "test.replay" }>;
export type TestReportRequest = Extract<Request, { type: "test.report" }>;
export type TestCancelRequest = Extract<Request, { type: "test.cancel" }>;
export type TestReadRequest = Extract<Request, { type: "test.read" }>;

export type TestVisitRequest = Extract<Request, { type: "test.visit" }>;
export type TestPreviewRequest = Extract<Request, { type: "test.preview" }>;
export type FolderOpenRequest = Extract<Request, { type: "folder.open" }>;
export type FolderListRequest = Extract<Request, { type: "folder.list" }>;
export type TestEventRequest = Extract<Request, { type: "test.event" }>;

export const testStartHandler: Handler<TestStartRequest> = {
  type: "test.start",
  handle: async (context, { line, workspace, entered, permission, gitAndGh }) => {
    const started = await startedRun(context, { line, workspace, entered, permission, gitAndGh });

    // Remembering is a convenience, the run has started.
    await rememberLastTest(context.collectionDir, line, { workspace, entered }).catch(() => undefined);

    return started;
  },
};

async function startedRun(context: StudioContext, start: FloorTestStart): Promise<{ run: string; folder: string }> {
  const { floorConnection, embeddedFloor } = context;

  if (floorConnection && embeddedFloor) return startFloorTestRun(context, floorConnection, start);
  const { line: lineId, ...rest } = start;
  const session = await startTestRun(context, { collectionDir: context.collectionDir, lineId, ...rest });

  context.testRuns.set(session.id, session);

  return { run: session.id, folder: session.state().folder };
}

export const testReplayHandler: Handler<TestReplayRequest> = {
  type: "test.replay",
  handle: async (context, request) => {
    const checked = await checkedReplay(context, request);
    const { floorConnection } = context;

    if (context.floorRuns.has(request.run) && floorConnection) return replayFloorTestRun(context, floorConnection, { run: request.run, from: checked.from, visitIndex: checked.index, permission: request.permission, needs: request.needs ?? {}, answer: request.answer });

    return replayedLocally(context, request, checked);
  },
};

interface CheckedReplay {
  from: TestRunState;
  line: TestLine;
  index: number;
}

async function checkedReplay(context: StudioContext, { run, visit, answer, needs = {} }: TestReplayRequest): Promise<CheckedReplay> {
  enforce(!answer || Object.keys(needs).length === 0, "a replay takes an answer or needs, not both");
  const from = await runStateOf(context, run);
  const { status, visits } = from;

  enforce(status !== "running" && status !== "waiting", `cancel run ${run} before replaying from it`);

  const line = await readTestLine(context.collectionDir, from.lineId);
  const index = visits.findIndex(({ id }) => id === visit);

  enforce(index !== -1, `run ${run} has no visit ${visit}`);

  const refusal = replayRefusalOf(line, visits, index);
  const { nodeId } = visits[index];

  enforce(refusal === undefined, refusal ?? "");
  if (answer) checkedReportOf(line, nodeId, answer);
  enforceNeedsDeclared(line, nodeId, needs);
  enforceNeedFilesOnDisk(fileNeedsOf(line, nodeId, needs));

  return { from, line, index };
}

async function replayedLocally(context: StudioContext, { visit, permission, answer, needs = {} }: TestReplayRequest, { from, index }: CheckedReplay): Promise<{ run: string; folder: string }> {
  const { visits, folder, lineId } = from;

  const { startItems } = await readRunSummary(folder);
  const session = await replayTestRun(context, { collectionDir: context.collectionDir, lineId, workspace: dirname(folder), permission, startItems, from: folder, visit, copied: visits.slice(0, index), answer, needs });

  context.testRuns.set(session.id, session);

  return { run: session.id, folder: session.state().folder };
}

export const testReportHandler: Handler<TestReportRequest> = {
  type: "test.report",
  handle: async (context, { run, visit, outcome, produced, files }) => {
    const followed = context.floorRuns.get(run);

    if (!followed) {
      await sessionOf(context, run).report(visit, { outcome, produced, ...(files && { files }) });

      return { reported: visit };
    }

    const line = await readTestLine(context.collectionDir, followed.state.lineId);

    const followedVisit = enforceVisitIn(followed.state, visit);

    enforceNotReported(followedVisit);

    const report = checkedReportOf(line, followedVisit.nodeId, { outcome, produced, files });

    await postFloorReport(followed.floor, { run, visit, report, files });

    return { reported: visit };
  },
};

export const testCancelHandler: Handler<TestCancelRequest> = {
  type: "test.cancel",
  handle: async (context, { run }) => {
    const followed = context.floorRuns.get(run);

    if (!followed) {
      await sessionOf(context, run).cancel();

      return { cancelled: run };
    }

    await cancelFloorRun(followed.floor, run);

    return { cancelled: run };
  },
};

export const testPreviewHandler: Handler<TestPreviewRequest> = {
  type: "test.preview",
  handle: async (context, { line, entered }) => {
    const [testLine, definitions, { agents }] = await Promise.all([readTestLine(context.collectionDir, line), snapshotPathsIn(context.collectionDir), readCollectionView(context.collectionDir, context.hostKeys)]);
    const agentSettings = new Map(agents.map(({ name, settings }) => [name, settings]));

    return { ...testPreviewOf(testLine, entered, definitions), whoAnswers: whoAnswersOf(testLine, agentSettings) };
  },
};

export const testReadHandler: Handler<TestReadRequest> = {
  type: "test.read",
  handle: async (context, { run }) => {
    return runStateOf(context, run);
  },
};

export const testVisitHandler: Handler<TestVisitRequest> = {
  type: "test.visit",
  handle: async (context, { run, visit }): Promise<VisitDetail> => {
    const state = await runStateOf(context, run);

    const { nodeId, copiedFrom = run } = enforceVisitIn(state, visit);

    const followed = context.floorRuns.get(run);

    return followed ? floorVisitDetail(context, followed, state, { run: copiedFrom, visit }) : sessionVisitDetail(state, visit, nodeId);
  },
};

// The embedded floor holds the visit; the line is the collection's, which is what that floor was started from.
async function floorVisitDetail({ collectionDir }: StudioContext, { floor }: FollowedFloorRun, state: TestRunState, { run, visit }: { run: string; visit: string }): Promise<VisitDetail> {
  return readFloorVisitDetail(floor, { runId: run, visitId: visit, line: await readTestLine(collectionDir, state.lineId) });
}

async function sessionVisitDetail(state: TestRunState, visit: string, nodeId: string): Promise<VisitDetail> {
  const [given, next, prompt, transcript, answerActions] = await Promise.all([readVisitGiven(state.folder, visit, state.bag ?? []), readVisitNext(state.folder, visit), readVisitPrompt(state.folder, visit), readVisitTranscript(state.folder, visit), answerActionsIn(state.folder, state.lineId, nodeId)]);

  return visitDetailOf({ visit, given, answerActions, next, prompt, transcript });
}

// A past run's definitions folder may be gone; its visit then offers no answer.
async function answerActionsIn(folder: string, lineId: string, nodeId: string): Promise<ReportAction[]> {
  const line = await readTestLine(join(folder, SNAPSHOT_FOLDER), lineId).catch(() => undefined);

  return line ? answerActionsOf(line, nodeId) : [];
}

/** The line as the run snapshotted it; what a mocked answer is shaped by. */
export function readSnapshotLine(folder: string, lineId: string): Promise<TestLine> {
  return readTestLine(join(folder, SNAPSHOT_FOLDER), lineId);
}

export const testEventHandler: Handler<TestEventRequest> = {
  type: "test.event",
  handle: async (context, { run, event, payload }) => {
    const followed = context.floorRuns.get(run);

    if (!followed) return sessionOf(context, run).event({ name: event, payload });

    const line = await readTestLine(context.collectionDir, followed.state.lineId);
    const answered = answeredByFloorEvent(line, followed.state.visits, { name: event, payload });

    await floorClientOf(followed.floor).events.post({ name: event, runId: run, payload: routedToRun(payload, run) });

    return { answered };
  },
};

// The floor routes an outside event to a run by payload.runId or payload.subjectKey.
function routedToRun(payload: SentEvent["payload"], run: string): SentEvent["payload"] {
  return payload.runId === undefined && payload.subjectKey === undefined ? { ...payload, runId: run } : payload;
}

// A report names its visit; any other event answers the visits whose node reports match it.
function answeredByFloorEvent(line: TestLine, visits: readonly VisitState[], sent: SentEvent): string[] {
  if (sent.name !== "station_run.reported") return answeredVisitsOf(line, visits, sent).map(({ visit }) => visit.id);

  return visits.filter(({ id, report }) => id === sent.payload.visitId && report === null).map(({ id }) => id);
}

export async function runStateOf(context: StudioContext, run: string): Promise<TestRunState> {
  const followed = context.floorRuns.get(run);
  const session = context.testRuns.get(run);

  if (followed) return followed.state;

  return session ? session.state() : pastRunOf(context, run);
}

async function pastRunOf(context: StudioContext, run: string): Promise<TestRunState> {
  const past = await readPastRun(context.collectionDir, run);

  enforce(past, `there is no test run ${run}`);

  return past;
}

function sessionOf(context: StudioContext, run: string): TestRunSession {
  const session = context.testRuns.get(run);

  enforce(session, `there is no test run ${run}`);

  return session;
}

export const folderOpenHandler: Handler<FolderOpenRequest> = {
  type: "folder.open",
  handle: async (context, { path }) => {
    const runFolder = await runFolderOf(context, path);

    enforce(runFolder, `${path} is not inside a test run's folder`);
    await enforceRealFolderInside(runFolder, path);
    context.openFolder(path);

    return { opened: path };
  },
};

async function runFolderOf({ testRuns, floorRuns, collectionDir }: StudioContext, path: string): Promise<string | undefined> {
  const liveFolders = [...testRuns.values()].map((session) => session.state().folder);
  const followedFolders = [...floorRuns.values()].map(({ state }) => state.folder);
  const pastFolders = (await pastTestRuns(collectionDir)).map(({ folder }) => folder);

  return [...liveFolders, ...followedFolders, ...pastFolders].find((folder) => isInside(folder, path));
}

async function enforceRealFolderInside(runFolder: string, path: string): Promise<void> {
  const realPath = await realpath(path).catch(() => undefined);

  enforce(realPath, `${path} is not a folder`);
  enforce(isInside(await realpath(runFolder), realPath), `${path} is not inside a test run's folder`);
  enforce(await isFolder(realPath), `${path} is not a folder`);
}

function isInside(folder: string, path: string): boolean {
  const inside = relative(folder, resolve(path));

  return inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside);
}

export const folderListHandler: Handler<FolderListRequest> = {
  type: "folder.list",
  handle: async (context, { path = homedir() }) => {
    enforceAbsolute(path, "the folder to list");
    enforce(await isFolder(path), `${path} is not a folder on disk`);

    return listFolder(path);
  },
};

async function listFolder(path: string): Promise<FolderListing> {
  const entries = await readdir(path, { withFileTypes: true });
  const parent = dirname(path);

  return {
    path,
    parent: parent === path ? null : parent,
    folders: namesOf(entries.filter((entry) => entry.isDirectory())),
    files: namesOf(entries.filter((entry) => !entry.isDirectory())),
  };
}

function namesOf(entries: { name: string }[]): string[] {
  return entries.map(({ name }) => name).sort();
}
