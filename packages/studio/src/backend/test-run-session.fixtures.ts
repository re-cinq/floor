import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { vi } from "vitest";
import { z } from "zod";
import { dirname, join } from "node:path";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { resultFrame, type ServerFrame } from "../protocol.js";
import type { StandInAnswer } from "../test-run/stand-in-report.js";
import { contextOver } from "./agent-run.fixtures.js";
import { answerFrame, type StudioContext } from "./requests.js";
import { startTestRun, type TestRunSession } from "./test-run-session.js";
import { collectionOnDisk, fakeClaudeScratch, type Client } from "./studio.fixtures.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import { REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";

const RESULT_LINE = { type: "result", result: "Done.\nLORE_NODE_RESULT: success", num_turns: 1, total_cost_usd: 0.0421, duration_ms: 8400 };

/** A fake claude that leaves 'A draft about tides.' in draft.md and states success, 0.0421 dollars and 8400 ms. */
export const WRITES_DRAFT = `#!/bin/sh\nprintf 'A draft about tides.\\n' > draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that leaves 'A draft about tides.' in draft.md, makes its visit folder read-only and states success. */
export const LOCKS_ITS_VISIT_FOLDER = `#!/bin/sh\nprintf 'A draft about tides.\\n' > draft.md\nchmod a-w ..\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that writes secret.txt in the run folder, links draft.md to it and states success. */
export const LINKS_ITS_DRAFT = `#!/bin/sh\nprintf 'secret\\n' > ../../../secret.txt\nln -s ../../../secret.txt draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that writes draft.md in an outside folder in the run folder, links notes to that folder and states success. */
export const LINKS_ITS_NOTES_FOLDER = `#!/bin/sh\nmkdir ../../../outside\nprintf 'secret\\n' > ../../../outside/draft.md\nln -s ../../../outside notes\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that leaves its own arguments,the prompt among them, in draft.md and states success. */
export const WRITES_ITS_PROMPT = `#!/bin/sh\nprintf '%s' "$*" > draft.md\nprintf '%s\\n' '${JSON.stringify(RESULT_LINE)}'\n`;
/** A fake claude that says one line, then sleeps 5 s before it would write survived.txt. */
export const SLEEPS_THEN_WRITES = `#!/bin/sh\nprintf '%s\\n' '{"type":"system","subtype":"init"}'\nsleep 5\nprintf 'still here\\n' > survived.txt\n`;
export const EXITS_WITH_3 = "#!/bin/sh\nexit 3\n";
/** The run folder's name for a review-loop run started at STARTED_AT. */
export const RUN_FOLDER = "review-loop-20261127-141230";
export const STARTED_AT = Date.parse("2026-11-27T14:12:30.000Z");
const ANSWER_DELAY_MS = 90_000;

export type TestRunContext = StudioContext;

export interface TestRunSetup {
  context: StudioContext;
  collectionDir: string;
  workspace: string;
  frames: ServerFrame[];
  opened: string[];
}

/** A StudioContext of real parts whose `claude` on PATH is `script`, the review-loop collection on disk and an empty workspace; all removed after `body`. */
export async function withTestRunSetup(script: string, body: (setup: TestRunSetup) => Promise<void>, files: readonly CollectionFile[] = REVIEW_LOOP_COLLECTION): Promise<void> {
  const { scratch, runEnv } = fakeClaudeScratch("floor-test-run-", script);
  const collectionDir = collectionOnDisk(files);
  const workspace = join(scratch, "workspace");
  const { context, frames, opened } = contextOver(collectionDir, runEnv);

  mkdirSync(workspace);

  try {
    await body({ context, collectionDir, workspace, frames, opened });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(collectionDir, { recursive: true, force: true });
  }
}

const PATH_MAX = 4095;
const LIVE_PATH_MARGIN = 5;
const NAME_MAX = 255;
const LONG_FOLDER_LENGTH = 200;

/** Adds a notes.md to the collection whose path is 5 characters under PATH_MAX where it lies, and over it once copied into the run folder's definitions folder. */
export function addFileTooDeepToSnapshot({ collectionDir }: TestRunSetup): void {
  const target = PATH_MAX - LIVE_PATH_MARGIN - collectionDir.length - 1;
  const fileName = "notes.md";
  const folders = ["review-loop"];

  while (target - folders.join("/").length - fileName.length - 2 > NAME_MAX) folders.push("d".repeat(LONG_FOLDER_LENGTH));

  const lastFolder = "e".repeat(target - folders.join("/").length - fileName.length - 2);
  const path = join(collectionDir, ...folders, lastFolder, fileName);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "notes\n");
}

/** Resolves once the agent has said its first line, as the studio broadcast it. */
export function untilAgentSpeaks({ frames }: TestRunSetup): Promise<void> {
  return vi.waitFor(() => {
    if (!frames.some(({ type }) => type === "run.output")) throw new Error("the agent has not spoken yet");
  });
}

export function startReviewLoopOnTides({ context, collectionDir, workspace }: TestRunSetup, clock: () => Date = () => new Date(STARTED_AT)): Promise<TestRunSession> {
  return startTestRun(context, { collectionDir, lineId: "review-loop", workspace, entered: { topic: "tides" }, permission: "acceptEdits" }, clock);
}

/** Service-line started with the clock standing still and idle at its service visit. */
export async function idleServiceLine({ context, collectionDir, workspace }: TestRunSetup): Promise<TestRunSession> {
  const session = await startTestRun(context, { collectionDir, lineId: "service-line", workspace, entered: {}, permission: "acceptEdits" }, () => new Date(STARTED_AT));

  await session.idle();

  return session;
}

/** Review-loop on tides, approved at 002-review-1 with the clock standing still. */
export async function settleReviewLoopApproved(setup: TestRunSetup): Promise<TestRunSession> {
  const session = await startReviewLoopOnTides(setup);

  await session.idle();
  await session.report("002-review-1", { outcome: "approved", produced: {} });

  return session;
}

/** Review-loop on tides started at STARTED_AT and approved at 002-review-1 ninety seconds later. */
export async function approveAfter90Seconds(setup: TestRunSetup): Promise<TestRunSession> {
  let now = STARTED_AT;
  const session = await startReviewLoopOnTides(setup, () => new Date(now));

  await session.idle();
  now += ANSWER_DELAY_MS;
  await session.report("002-review-1", { outcome: "approved", produced: {} });

  return session;
}

/** What a report came to: the refusal's message or "reported", and the run as it stands afterwards. */
export async function refusalOf(session: TestRunSession, visitId: string, answer: StandInAnswer) {
  const refusal = await session.report(visitId, answer).then(
    () => "reported",
    (thrown: Error) => thrown.message,
  );
  const { status, visits } = session.state();

  return { refusal, status, visits: visits.map(({ id, report }) => [id, report?.outcome ?? null]) };
}

export function endOf(session: TestRunSession) {
  const { status, ending, visits } = session.state();

  return { status, ending, visits: visits.map(({ id, report }) => [id, report]) };
}

/** "idle" once the session idles, or the message it rejected with. */
export function idleOrMessage(session: TestRunSession): Promise<string> {
  return session.idle().then(
    () => "idle",
    (error: Error) => error.message,
  );
}

/** The parsed lines of a JSON-lines file. */
export function jsonLinesIn(path: string): unknown[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as unknown);
}

/** Starts review-loop on tides in `workspace` and waits for the run to idle; the answer to the start. */
export async function startReviewLoop(workspace: string, context: TestRunContext, permission: "acceptEdits" | "bypass" = "acceptEdits"): ReturnType<typeof answerFrame> {
  const start = { id: "t1", type: "test.start", line: "review-loop", workspace, entered: { topic: "tides" }, permission };
  const answer = await answerFrame(JSON.stringify(start), context);

  await allRunsIdle(context);

  return answer;
}

/** Resolves once every run the context started has idled. */
export async function allRunsIdle(context: TestRunContext): Promise<void> {
  await Promise.all([...context.testRuns.values()].map((session) => session.idle()));
}

/** `withTestRunSetup` over `script` (WRITES_DRAFT by default) with XDG_CONFIG_HOME stubbed to a scratch folder, removed after `body`. */
export async function withRememberedSetup(body: (setup: TestRunSetup & { configFolder: string }) => Promise<void>, script = WRITES_DRAFT): Promise<void> {
  const configFolder = mkdtempSync(join(tmpdir(), "floor-last-tests-"));

  vi.stubEnv("XDG_CONFIG_HOME", configFolder);

  try {
    await withTestRunSetup(script, (setup) => body({ ...setup, configFolder }));
  } finally {
    rmSync(configFolder, { recursive: true, force: true });
  }
}

/** Rewrites the run.json in `folder` to say the run settled with a finished ending. */
export function settleRunOnDisk(folder: string): void {
  const summaryFile = join(folder, "run.json");
  const summary = JSON.parse(readFileSync(summaryFile, "utf8")) as object;

  writeFileSync(summaryFile, JSON.stringify({ ...summary, status: "settled", ending: { outcome: "finished" } }));
}

const startedRun = z.object({ run: z.string(), folder: z.string() });

/** The run and folder a test.start or test.replay answered with. */
export function startedRunOf(answer: ServerFrame): z.infer<typeof startedRun> {
  return startedRun.parse(resultFrame.parse(answer).result);
}

export function startedFolderOf(answer: ServerFrame): string {
  return startedRunOf(answer).folder;
}

/** Starts review-loop, settles it on disk, replays it from `visit` and waits for the new run to idle. */
export async function replayedReviewLoop(
  { context, workspace }: Pick<TestRunSetup, "context" | "workspace">,
  visit = "002-review-1",
  permission: "acceptEdits" | "bypass" = "acceptEdits",
): Promise<{ oldFolder: string; run: string; folder: string }> {
  const oldFolder = startedFolderOf(await startReviewLoop(workspace, context));

  settleRunOnDisk(oldFolder);

  const { run, folder } = startedRunOf(await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run: oldFolder, visit, permission }), context));

  await allRunsIdle(context);

  return { oldFolder, run, folder };
}

export interface ReplayRequest {
  context: TestRunContext;
  workspace: string;
  run: string;
  visit: string;
  answer?: StandInAnswer;
  needs?: Record<string, string>;
  permission?: "acceptEdits" | "bypass";
}

/** Sends test.replay and returns the frame answered with the run folders it created in `workspace`. */
export async function replayAnswerAndNewFolders({ context, workspace, run, visit, answer, needs, permission = "acceptEdits" }: ReplayRequest) {
  const foldersBefore = readdirSync(workspace);
  const frame = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit, answer, needs, permission }), context);

  return { answer: frame, newFolders: readdirSync(workspace).filter((name) => !foldersBefore.includes(name)) };
}

/** The visits of the run a test.replay answered with, once every run is idle. */
export async function replayedVisits(context: TestRunContext, frame: ServerFrame) {
  await allRunsIdle(context);

  const { testRuns } = context;
  const { run } = startedRunOf(frame);

  return (testRuns.get(run)?.state() ?? { visits: [] }).visits;
}

/** Starts review-loop and settles it on disk, ready to replay from. */
export async function settledReviewLoop({ context, workspace }: Pick<TestRunSetup, "context" | "workspace">): Promise<string> {
  const run = startedFolderOf(await startReviewLoop(workspace, context));

  settleRunOnDisk(run);

  return run;
}

export async function startedReviewLoop(client: Client, folder: string) {
  mkdirSync(folder);
  client.send({ id: "t1", type: "test.start", line: "review-loop", workspace: folder, entered: { topic: "tides" }, permission: "acceptEdits" });
  const started = await client.nextOfType("result");

  const draftPath = join(startedFolderOf(started), "visits", "001-write-1", "outputs", "draft.md");

  return { started, changed: await changedFrame(client, "waiting"), draftPath };
}

export async function changedFrame(client: Client, status: TestRunState["status"]) {
  let changed = await client.nextOfType("test.changed");

  while (changed.state.status !== status) changed = await client.nextOfType("test.changed");

  return changed;
}

/** `withTestRunSetup` over WRITES_DRAFT with review-loop started on tides, registered with the context and idle. */
export async function withRegisteredReviewLoop(
  body: (setup: TestRunSetup, session: TestRunSession) => Promise<void>,
  files: readonly CollectionFile[] = REVIEW_LOOP_COLLECTION,
) {
  await withTestRunSetup(WRITES_DRAFT, async (setup) => {
    const { testRuns } = setup.context;
    const session = await startReviewLoopOnTides(setup);

    testRuns.set(session.id, session);
    await session.idle();
    await body(setup, session);
  }, files);
}
