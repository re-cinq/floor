// The report a stand-in answer makes for a visit, and the files it supplies, before anything is recorded.
import type { Report } from "@re-cinq/floor-contracts";
import { standInReport, type StandInAnswer } from "../test-run/stand-in-report.js";
import { stationAt } from "../test-run/test-line.js";
import type { VisitState } from "../test-run/test-visit.js";
import type { RunWork } from "./test-run-session.js";
import { suppliedTargets } from "./test-run-supplied-files.js";
import { outputsFolderOf } from "./test-run-visit-files.js";

export interface AcceptedReport {
  visit: VisitState;
  report: Report;
  targets: Record<string, string>;
}

export function answeredReportOf({ run, state }: RunWork, visit: VisitState, answer: StandInAnswer): AcceptedReport {
  const report = standInReport(run.line, visit.nodeId, answer);
  const outputsFolder = outputsFolderOf(state.folder, visit.id);
  const targets = suppliedTargets(stationAt(run.line, visit.nodeId).station, answer.files ?? {}, outputsFolder);
  const produced = { ...report.produced, ...targets };

  return { visit, report: Object.keys(produced).length === 0 ? report : { ...report, produced }, targets };
}
