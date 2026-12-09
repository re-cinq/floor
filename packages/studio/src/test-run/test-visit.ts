// A visit of a local test run, and the run itself: its line, its start items and the visits so far.
import type { Item, Report } from "@re-cinq/floor-contracts";
import type { TestLine } from "./test-line.js";
import type { VisitKind } from "./visit-kind.js";

export interface TestVisit {
  id: string;
  nodeId: string;
  iteration: number;
  station: string | null;
  report: Report | null;
}

/** Where an open service visit stands on the queue: the tag it waits on, who claimed it, why it was given up. */
export interface Dispatch {
  tag: string;
  claimedBy?: string;
  claimedAt?: string;
  gaveUp?: string;
}

export interface VisitState extends TestVisit {
  kind: VisitKind;
  /** What a person reads for the visit, like 001-write-1; set on a floor run's visits. */
  label?: string;
  /** The visit's id on the floor's wire; on the embedded floor every visit's floorVisitId is its own id. */
  floorVisitId?: string;
  /** Set when a worker, not a person or agent here, answered the visit. */
  answeredBy?: { worker?: string };
  /** The run this visit was copied from into a replay; unset on a run's own visits. */
  copiedFrom?: string;
  dispatch?: Dispatch;
  /** The visit's own folder on disk; set on agent visits. */
  folder?: string;
  needs: Record<string, string>;
  report: Report | null;
  openedAt: string;
  reportedAt?: string;
  agentDurationMs?: number;
  costUsd?: number;
}

export interface TestRun {
  line: TestLine;
  startItems: Record<string, Item>;
  visits: readonly TestVisit[];
}
