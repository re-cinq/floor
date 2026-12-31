// What the runs in memory hold, shared by every store and history over the same state.

import { enforce } from "@re-cinq/floor-assembly-lines";
import type { StoredVisit } from "./memory-open-visit.js";
import type { FloorEvent } from "./events.js";
import { canonicalRepoOrNull } from "./repo-name.js";
import type { GivenUpVisit } from "./run-store.js";
import { isOnSubject } from "./subject-key.js";
import type { Run } from "./types.js";

export interface StoredRun {
  run: Run;
  /** The schedule whose tick started the run, null for a run a service started. */
  schedule: string | null;
}

export interface MemoryRunState {
  runs: StoredRun[];
  visits: StoredVisit[];
}

export function createMemoryRunState(): MemoryRunState {
  return { runs: [], visits: [] };
}

/** The hashes the start items' refs and the reported values and sessions name. */
export function blobsNamedByRuns(state: MemoryRunState): string[] {
  const startRefs = state.runs.flatMap(({ run }) => Object.values(run.startItems).map((startItem) => startItem.ref));
  const reportRefs = state.visits.flatMap((visit) => [...Object.values(visit.report?.produced ?? {}), visit.report?.sessionRef]);

  return [...startRefs, ...reportRefs].filter((hash): hash is string => typeof hash === "string");
}

/** A visit is open while it has no report and its run has not finished. */
export function openVisitIds({ runs, visits }: MemoryRunState): Set<string> {
  const openRunIds = new Set(runs.filter(({ run }) => run.finishedAt === null).map(({ run }) => run.id));

  return new Set(visits.filter((visit) => visit.report === null && openRunIds.has(visit.runId)).map((visit) => visit.id));
}

export function findRun(state: MemoryRunState, runId: string): StoredRun | undefined {
  return state.runs.find((candidate) => candidate.run.id === runId);
}

export function storedRunOf(state: MemoryRunState, runId: string): StoredRun {
  const stored = findRun(state, runId);

  enforce(stored, `no run "${runId}"`);

  return stored;
}

export function runsById(runs: Run[]): Map<string, Run> {
  return new Map(runs.map((run) => [run.id, run]));
}

/** Every visit is opened through its run and no run is ever removed, so a visit's run is always there. */
export function runForVisit(byId: Map<string, Run>, visit: StoredVisit): Run {
  const run = byId.get(visit.runId);

  enforce(run, `visit "${visit.id}" has no run "${visit.runId}"`);

  return run;
}

export function visitsOfRun(state: MemoryRunState, runId: string): StoredVisit[] {
  return state.visits.filter((visit) => visit.runId === runId);
}

/** The run a visit was opened for, undefined for a visit nobody opened. */
export function runOfVisit(state: MemoryRunState, visitId: string): string | undefined {
  const opened = state.visits.find((visit) => visit.id === visitId);

  return opened?.runId;
}

/** The join in sql.ts's givenUpVisitRows. */
export function givenUpVisitsOf(state: MemoryRunState, events: FloorEvent[]): GivenUpVisit[] {
  const dead = events.filter((event) => event.name === "station_run.dispatch" && event.deadAt !== null);
  const waiting = state.visits.filter((visit) => visit.report === null && settledAtOf(state, visit.runId) === null);

  return waiting.flatMap((visit) => dead.filter((event) => event.runId === visit.runId && (event.payload as { visitId: string }).visitId === visit.id).map((event) => ({ visitId: visit.id, error: event.lastError! })));
}

/** The run lock's key for starts on one subject, which the unique index serialises in SQL. */
export function subjectLockKey(repo: string | null, subjectKey: string): string {
  return `subject:${canonicalRepoOrNull(repo)}:${subjectKey}`;
}

/** When the run settled: null while open, undefined for a run the state does not hold. */
export function settledAtOf(state: MemoryRunState, runId: string): Date | null | undefined {
  return findRun(state, runId)?.run.finishedAt;
}

/** The unique index in SQL: one open run per repo and subject key. */
export function openRunBySubject(state: MemoryRunState, repo: string | null, subjectKey: string): StoredRun | undefined {
  return state.runs.find(({ run }) => run.repo === canonicalRepoOrNull(repo) && run.subjectKey === subjectKey && run.finishedAt === null);
}

/** The run a caller's spelling of a subject finds: the one kept under it as written, before one kept folded. */
export function runOnSubject(state: MemoryRunState, repo: string | null, subjectKey: string): StoredRun | undefined {
  const respelled = state.runs.find(({ run }) => run.repo === canonicalRepoOrNull(repo) && run.finishedAt === null && isOnSubject(run, subjectKey));

  return openRunBySubject(state, repo, subjectKey) ?? respelled;
}
