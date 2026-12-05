// What a waiting visit offers a person: the outcomes they can report and the events they can send.
import type { LineNode, WhenValue } from "@re-cinq/floor-contracts";
import { otherOutputsOf, outcomeFieldsOf, type OutcomeField } from "./outcome-fields.js";
import { stationAt, type TestLine } from "./test-line.js";
import type { VisitState } from "./test-visit.js";
import { waitsForAnswer } from "./visit-kind.js";

export type ReportAction = { kind: "report"; outcome: string; description?: string; fields: OutcomeField[]; others: OutcomeField[] };

export type StandInAction = ReportAction | { kind: "event"; outcome: string; event: string; payload: Record<string, WhenValue> };

export function standInActionsOf(line: TestLine, nodeId: string): StandInAction[] {
  const { node, station } = stationAt(line, nodeId);
  const reports = node.reports ?? [];

  return [...eventActionsOf(reports), ...reportActionsOf(line, nodeId, station.outcomes, reports)];
}

export function answerActionsOf(line: TestLine, nodeId: string): ReportAction[] {
  const { station } = stationAt(line, nodeId);

  return station.outcomes.map((outcome) => reportActionOf(line, nodeId, outcome));
}

export function isWaiting({ kind, report, reportedAt }: VisitState): boolean {
  return waitsForAnswer(kind) && report === null && !reportedAt;
}

export function waitingActionsOf(line: TestLine, visits: VisitState[]): Record<string, StandInAction[]> {
  const waiting = visits.filter(isWaiting);

  return Object.fromEntries(waiting.map(({ id, nodeId }) => [id, standInActionsOf(line, nodeId)]));
}

function eventActionsOf(reports: NonNullable<LineNode["reports"]>): StandInAction[] {
  return reports.map((entry) => ({ kind: "event", outcome: entry.outcome, event: entry.on, payload: entry.when ?? {} }));
}

function reportActionsOf(
  line: TestLine,
  nodeId: string,
  outcomes: string[],
  reports: NonNullable<LineNode["reports"]>,
): StandInAction[] {
  const answered = reports.map((entry) => entry.outcome);

  return outcomes
    .filter((outcome) => !answered.includes(outcome))
    .map((outcome) => reportActionOf(line, nodeId, outcome));
}

function reportActionOf(line: TestLine, nodeId: string, outcome: string): ReportAction {
  const fields = outcomeFieldsOf(line, nodeId, outcome);
  const { produces, outcomeDescriptions } = stationAt(line, nodeId).station;
  const others = otherOutputsOf(produces, fields);
  const description = outcomeDescriptions?.[outcome];

  return { kind: "report", outcome, ...(description === undefined ? {} : { description }), fields, others };
}
