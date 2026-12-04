// A replay of a settled test run: a new run beside it that starts with the visits before the chosen one copied.
import { cp } from "node:fs/promises";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { rehomedVisitOf } from "../test-run/rehome-visit.js";
import type { TestLine } from "../test-run/test-line.js";
import { entriesOfVisits } from "../test-run/timeline.js";
import { visitRecordOf } from "../test-run/visit-record.js";
import type { TestRun, VisitState } from "../test-run/test-visit.js";
import { visitKindOf } from "../test-run/visit-kind.js";
import type { StudioContext } from "./requests.js";
import { appendTimeline, readTimeline } from "./test-run-timeline.js";
import { visitFolderOf, writeVisitInputs, writeVisitRecord } from "./test-run-visit-files.js";
import { createRun, sessionOf, stepRun, trackStep, type RunWork, type TestRunSession } from "./test-run-session.js";

export interface TestRunReplay {
  collectionDir: string;
  lineId: string;
  workspace: string;
  permission: "acceptEdits" | "bypass";
  startItems: TestRun["startItems"];
  from: string;
  visit: string;
  copied: readonly VisitState[];
}

export async function replayTestRun(context: StudioContext, replay: TestRunReplay, clock: () => Date = () => new Date()): Promise<TestRunSession> {
  const { startItems, copied, from, visit, ...start } = replay;
  const work = await createRun(context, { ...start, entered: {} }, { startedAt: clock(), startItems, clock, replayOf: { run: from, visit } }, (opened) => seedCopiedVisits(opened, from, copied));
  void trackStep(work, stepRun(work));

  return sessionOf(work);
}

async function seedCopiedVisits({ run, state }: RunWork, from: string, copied: readonly VisitState[]): Promise<void> {
  const rehomed = copied.map((visit) => rehomedVisitOf(visit, from, state.folder));

  for (const visit of rehomed) {
    await copyVisitFiles(run.line, from, state.folder, visit);
  }

  state.visits.push(...rehomed.map((visit) => ({ ...visit, kind: visitKindOf(run.line, visit.nodeId), floorVisitId: undefined, answeredBy: undefined })));
  await copyTimeline(from, state.folder, rehomed);
}

async function copyVisitFiles(line: TestLine, from: string, to: string, visit: VisitState): Promise<void> {
  const { id, report } = visit;

  enforce(report !== null, `copied visit ${id} has no report`);
  await cp(visitFolderOf(from, id), visitFolderOf(to, id), { recursive: true });
  await Promise.all([writeVisitRecord(to, visitRecordOf(line, visit, report)), writeVisitInputs(to, id, visit.needs)]);
}

async function copyTimeline(from: string, to: string, copied: readonly VisitState[]): Promise<void> {
  const copiedEntries = entriesOfVisits(await readTimeline(from), new Set(copied.map((visit) => visit.id)));

  for (const entry of copiedEntries) {
    await appendTimeline(to, entry);
  }
}
