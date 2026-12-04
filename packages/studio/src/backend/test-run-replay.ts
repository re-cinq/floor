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
import type { StandInAnswer } from "../test-run/stand-in-report.js";
import { answeredReportOf } from "./test-run-answered-report.js";
import { createRun, noteOpened, noteReported, openNextVisit, sessionOf, stepRun, trackStep, type RunWork, type TestRunSession } from "./test-run-session.js";
import { writeSuppliedFiles } from "./test-run-supplied-files.js";

export interface TestRunReplay {
  collectionDir: string;
  lineId: string;
  workspace: string;
  permission: "acceptEdits" | "bypass";
  startItems: TestRun["startItems"];
  from: string;
  visit: string;
  copied: readonly VisitState[];
  answer?: StandInAnswer;
  needs?: Record<string, string>;
}

export async function replayTestRun(context: StudioContext, replay: TestRunReplay, clock: () => Date = () => new Date()): Promise<TestRunSession> {
  const { startItems, copied, from, visit, answer, needs, ...start } = replay;
  const work = await createRun(context, { ...start, entered: {} }, { startedAt: clock(), startItems, clock, replayOf: { run: from, visit } }, (opened) => seedReplay(opened, from, copied, answer));
  void trackStep(work, stepRun(work, needs));

  return sessionOf(work);
}

async function seedReplay(work: RunWork, from: string, copied: readonly VisitState[], answer?: StandInAnswer): Promise<void> {
  await seedCopiedVisits(work, from, copied);
  if (answer) await seedAnswer(work, answer);
}

async function seedAnswer(work: RunWork, answer: StandInAnswer): Promise<void> {
  const { state } = work;
  const visit = openNextVisit(work);
  const { report, targets } = answeredReportOf(work, visit, answer);

  state.visits.push(visit);
  await noteOpened(work, visit);
  visit.report = report;
  await writeSuppliedFiles(targets, answer.files ?? {});
  await noteReported(work, visit, report);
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
