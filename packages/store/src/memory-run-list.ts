// The list of runs in memory: the filter and the order of listQuery in sql.ts, as pure functions.

import { canonicalRepoOrNull } from "./repo-name.js";
import { cursorTextOf, dateOfCursorText, decodeRunCursor, encodeRunCursor, type RunPosition } from "./run-cursor.js";
import type { Page, PageOf, RunFilter } from "./run-shapes.js";
import { isOnSubject } from "./subject-key.js";
import type { Run } from "./types.js";

export function positionOf(run: Run): RunPosition {
  return { createdAt: cursorTextOf(run.createdAt), id: run.id };
}

/** Newest first, the larger id first among runs created at the same moment. */
export function newestFirst(left: Run, right: Run): number {
  return right.createdAt.getTime() - left.createdAt.getTime() || (left.id < right.id ? 1 : left.id > right.id ? -1 : 0);
}

export function matchesFilter(run: Run, filter: RunFilter): boolean {
  return [
    agrees(filter.lineId, (lineId) => run.lineId === lineId),
    agrees(filter.repo, (repo) => run.repo === canonicalRepoOrNull(repo)),
    agrees(filter.subjectKey, (subjectKey) => isOnSubject(run, subjectKey)),
    agrees(filter.since, (since) => run.createdAt >= since),
    agrees(filter.open, (open) => (run.finishedAt === null) === open),
  ].every(Boolean);
}

/** A condition the filter leaves unset holds for every run. */
function agrees<Wanted>(wanted: Wanted | undefined, holds: (given: Wanted) => boolean): boolean {
  return wanted === undefined || holds(wanted);
}

/** One page of the runs that pass the filter, newest first, with the cursor to read on from when the page is full. */
export function pageOfRuns(allRuns: Run[], filter: RunFilter, page: Page): PageOf<Run> {
  const cursor = page.cursor ? decodeRunCursor(page.cursor) : undefined;
  const runs = allRuns
    .filter((run) => matchesFilter(run, filter) && (!cursor || isAfterCursor(run, cursor)))
    .sort(newestFirst)
    .slice(0, page.limit)
    .map((run) => structuredClone(run));
  const last = runs.at(-1);

  return { items: runs, nextCursor: last && runs.length === page.limit ? encodeRunCursor(positionOf(last)) : null };
}

function isAfterCursor(run: Run, cursor: RunPosition): boolean {
  return newestFirst({ ...run, createdAt: dateOfCursorText(cursor.createdAt), id: cursor.id }, run) < 0;
}
