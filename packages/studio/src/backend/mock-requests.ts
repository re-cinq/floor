// The requests that name the agent CLI on this machine and ask it to make up the answer of a waiting visit.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "@floor/agent-runner";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { GivenNeed, Request, RunLine } from "../protocol.js";
import type { TestLine } from "../test-run/test-line.js";
import { harnessOn, type Harness } from "../run/harness.js";
import { mockAnswerOf, type MockAnswer } from "../run/mock-answer.js";
import { mockCommandOf } from "../run/mock-command.js";
import { mockPromptOf } from "../run/mock-prompt.js";
import { lastResultLine } from "../run/result-line.js";
import { answerActionsOf } from "../test-run/stand-in-actions.js";
import type { VisitState } from "../test-run/test-visit.js";
import { enforceVisitIn, type BagEntry, type TestRunState } from "../test-run/test-run-state.js";
import { stationAt } from "../test-run/test-line.js";
import { hostPathOf, isExecutable } from "./host-cli.js";
import type { Handler, StudioContext } from "./requests.js";
import { readFloorVisitDetail } from "./floor-visit-detail.js";
import { readTestLine } from "./read-test-line.js";
import { readVisitGiven } from "./test-run-visit-files.js";
import { readSnapshotLine, runStateOf } from "./test-run-requests.js";

export type MockHarnessRequest = Extract<Request, { type: "mock.harness" }>;
export type TestMockRequest = Extract<Request, { type: "test.mock" }>;

const MOCK_TIMEOUT_MS = 120_000;

export const mockHarnessHandler: Handler<MockHarnessRequest> = {
  type: "mock.harness",
  handle: async (context) => ({ harness: harnessOf(context) ?? null }),
};

export const testMockHandler: Handler<TestMockRequest> = {
  type: "test.mock",
  handle: async (context, { run, visit, outcome }) => {
    const harness = harnessOf(context);

    enforce(harness, "no claude or codex on PATH");
    const state = await runStateOf(context, run);

    enforce(state.actions[visit], `${visit} is not waiting`);
    enforce(state.bag, `${visit} is not waiting`);
    const waiting = enforceVisitIn(state, visit);
    const { line, readGiven } = await mockSourceOf(context, state, { run, visit: waiting, bag: state.bag });
    const { nodeId } = waiting;
    const action = answerActionsOf(line, nodeId).find((each) => each.outcome === outcome);

    enforce(action, `the station reports no outcome ${outcome}`);
    const prompt = mockPromptOf({ stationDescription: stationAt(line, nodeId).station.description, action, given: await readGiven() });
    const first = mockAnswerOf(await replyOf(context, harness, prompt), action);
    const answer = "refusal" in first ? mockAnswerOf(await replyOf(context, harness, `${prompt}\n\nYour last reply was refused: ${first.refusal}`), action) : first;

    const { produced, files } = enforceAnswer(answer);

    return { outcome, produced, files };
  },
};

// A followed floor run holds its visits on the embedded floor and its line in the collection; an old run keeps both in its folder.
async function mockSourceOf(context: StudioContext, state: TestRunState, { run, visit, bag }: { run: string; visit: VisitState; bag: BagEntry[] }): Promise<{ line: TestLine; readGiven: () => Promise<GivenNeed[]> }> {
  const followed = context.floorRuns.get(run);

  if (!followed) return { line: await readSnapshotLine(state.folder, state.lineId), readGiven: () => readVisitGiven(state.folder, visit.id, bag) };
  const line = await readTestLine(context.collectionDir, state.lineId);

  return { line, readGiven: async () => (await readFloorVisitDetail(followed.floor, { runId: run, visitId: visit.id, line })).given };
}

function harnessOf(context: StudioContext): Harness | undefined {
  return harnessOn(hostPathOf(context),isExecutable);
}

async function replyOf(context: StudioContext, harness: Harness, prompt: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "studio-mock-"));

  try {
    const replyFile = join(folder, "reply.txt");
    const lines: RunLine[] = [];
    const running = runProcess({ command: mockCommandOf(harness, prompt, replyFile), folder, env: context.runEnv }, (line) => lines.push(line));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      running.cancel();
    }, MOCK_TIMEOUT_MS);

    const ending = await running.done.finally(() => clearTimeout(timer));

    enforce(!timedOut, `${harness} did not answer within 120 s`);
    enforce(!ending.error, ending.error ?? "");
    enforce(ending.exitCode === 0, `${harness} ended with exit code ${ending.exitCode}: ${stderrOf(lines)}`);

    return harness === "claude" ? claudeReplyIn(lines) : await codexReplyIn(replyFile);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function stderrOf(lines: RunLine[]): string {
  return lines.filter((line) => line.stream === "stderr").map((line) => line.text).join("\n");
}

function claudeReplyIn(lines: RunLine[]): string {
  const resultLine = lastResultLine(lines);

  enforce(resultLine, "claude gave no reply");
  enforce(resultLine.result !== undefined, "claude gave no reply");

  return resultLine.result;
}

async function codexReplyIn(replyFile: string): Promise<string> {
  enforce(existsSync(replyFile), "codex wrote no reply");

  return readFile(replyFile, "utf8");
}

function enforceAnswer(answer: MockAnswer): Extract<MockAnswer, { produced: unknown }> {
  if ("refusal" in answer) {
    throw new Error(answer.refusal);
  }

  return answer;
}
