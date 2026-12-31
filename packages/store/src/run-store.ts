// The port through which a run's state is read and changed, whatever holds the runs. See docs/assembly_run_storage.md, "The store".

import type { Transition } from "@re-cinq/floor-assembly-lines";
import type { RunMetrics } from "./metrics-sql.js";
import type { VisitFilter } from "./rows.js";
import type { Item, Report, Run, Visit } from "./types.js";
import type { Page, PageOf, RunFilter, RunStart, StartResult, StartRunInput } from "./run-shapes.js";

export type { Run };

export interface OpenVisitResult {
  visit: Visit;
  created: boolean;
}

export interface GivenUpVisit {
  visitId: string;
  error: string;
}

export interface RunStore {
  start(input: StartRunInput): Promise<StartResult>;
  get(runId: string): Promise<Run | null>;
  startOf(runId: string): Promise<RunStart | null>;
  list(filter: RunFilter, page: Page): Promise<PageOf<Run>>;
  cancel(runId: string, reason: string): Promise<Run>;
  fail(runId: string, reason: string): Promise<Run>;
  bag(runId: string): Promise<Record<string, Item>>;
  bagOf(run: Run): Promise<Record<string, Item>>;
  next(runId: string): Promise<Transition>;
  nodeStartedBy(runId: string, eventName: string): Promise<string | null>;
  settle(runId: string): Promise<Run>;
  openVisit(runId: string, nodeId: string, iteration: number, branch?: number): Promise<OpenVisitResult>;
  openVisitByHand(runId: string, nodeId: string, requestedBy: string): Promise<OpenVisitResult>;
  report(visitId: string, report: Report, worker?: string): Promise<Visit>;
  visits(runId: string, filter?: VisitFilter): Promise<Visit[]>;
  hasOpenRun(lineId: string): Promise<boolean>;
  /** Whether this repository has a run still open on its own version of the line. */
  hasOpenRunOfRepoLine(lineId: string, repo: string): Promise<boolean>;
  currentNode(runId: string): Promise<string | null>;
  overdueVisits(now: Date): Promise<Visit[]>;
  /** The visits with no report, of runs still open, whose dispatch is dead: each with the error it died with. */
  visitsGivenUp(): Promise<GivenUpVisit[]>;
  /** Moves the deadline of a visit still open; a reported visit keeps its own. */
  extendDeadline(visitId: string, deadline: Date): Promise<void>;
  metrics(now: Date): Promise<RunMetrics>;
  visit(visitId: string): Promise<Visit | null>;
  /** The visits with these ids, in no particular order; an id that names no visit is left out. */
  visitsByIds(visitIds: string[]): Promise<Visit[]>;
  /** The run still open that holds this subject on this repo (null matches runs without one); null when none does. */
  openRunBySubject(repo: string | null, subjectKey: string): Promise<Run | null>;
}
