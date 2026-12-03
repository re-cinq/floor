// A replay of a settled test run: a new run beside it that starts with the visits before the chosen one copied.
import type { TestRun, VisitState } from "../test-run/test-visit.js";
import { visitKindOf } from "../test-run/visit-kind.js";
import type { StudioContext } from "./requests.js";
import { createRun, sessionOf, stepRun, trackStep, type TestRunSession } from "./test-run-session.js";

export interface TestRunReplay {
  collectionDir: string;
  lineId: string;
  workspace: string;
  permission: "acceptEdits" | "bypass";
  startItems: TestRun["startItems"];
  copied: readonly VisitState[];
}

export async function replayTestRun(context: StudioContext, replay: TestRunReplay, clock: () => Date = () => new Date()): Promise<TestRunSession> {
  const { startItems, copied, ...start } = replay;
  const work = await createRun(context, { ...start, entered: {} }, { startedAt: clock(), startItems, clock });
  const { run, state } = work;

  state.visits.push(...copied.map((visit) => ({ ...visit, kind: visitKindOf(run.line, visit.nodeId), floorVisitId: undefined, answeredBy: undefined })));
  void trackStep(work, stepRun(work));

  return sessionOf(work);
}
