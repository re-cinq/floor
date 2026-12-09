// The state of a local test run that goes to the page: where it is, how it ended and the visits so far.
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Item } from "@re-cinq/floor-contracts";
import type { DispatchStatus } from "../test-floor/dispatch-queue.js";
import type { StandInAction } from "./stand-in-actions.js";
import type { VisitState } from "./test-visit.js";

export interface TestRunState {
  folder: string;
  lineId: string;
  status: "running" | "waiting" | "settled" | "stopped";
  ending?: TestRunEnding;
  replayOf?: ReplaySource;
  permission?: "acceptEdits" | "bypass";
  problem?: string;
  visits: DispatchedVisit[];
  actions: Record<string, StandInAction[]>;
  bag?: BagEntry[];
}

export interface ReplaySource {
  run: string;
  visit: string;
  label?: string;
}

export type DispatchedVisit = VisitState & { dispatch?: DispatchStatus };

export interface BagEntry {
  name: string;
  kind: Item["kind"];
  ref: string;
  by: string;
  size?: number;
}

export interface TestRunListing {
  run: string;
  line: string;
  folder: string;
  status: TestRunState["status"];
  startedAt: string;
  ending?: TestRunEnding;
}

export interface TestRunEnding {
  outcome: "finished" | "iteration_max" | "error" | "failed" | "cancelled";
  reason?: string;
}

export function enforceVisitIn({ visits }: Pick<TestRunState, "visits">, visitId: string): VisitState {
  const visit = visits.find(({ id }) => id === visitId);

  enforce(visit, noVisitMessage(visitId));

  return visit;
}

export function enforceNotReported(visit: VisitState): void {
  enforce(visit.report === null, `visit ${visit.label ?? visit.id} has already reported ${visit.report?.outcome}`);
}

export function noVisitMessage(visitId: string): string {
  return `the run has no visit ${visitId}`;
}
