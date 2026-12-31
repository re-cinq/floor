// A start by hand on a run in memory, as reopen-run.ts does it in SQL: refuse first, then reopen a finished run and close the visits its walk would otherwise wait on.

import { enforce } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog } from "./definitions.js";
import type { EventQueue } from "./events.js";
import type { RecordTrail } from "./records.js";
import { noteMissingCost } from "./report-effects.js";
import { appendToJournal, type EnteredListener, type MemoryJournalState } from "./memory-journal-feed.js";
import { isClosedByHand, visitOf } from "./memory-open-visit.js";
import { openRunBySubject, storedRunOf, visitsOfRun, type MemoryRunState } from "./memory-run-state.js";
import { runReopenedEvent } from "./run-args.js";
import { reopened } from "./run-settling.js";
import type { Run, StationBody } from "./types.js";

export interface HandClearing {
  state: MemoryRunState;
  definitions: DefinitionCatalog;
  events: EventQueue;
  records: RecordTrail;
  now: () => Date;
  requestedBy: string;
  journal: MemoryJournalState;
  onEntered: EnteredListener;
}

/** Refuses before changing anything: a settled run is reopened unless another open run holds its subject; open visits are closed, every one on a reopened run, only the human ones on an open run. */
export async function clearTheWayByHand(run: Run, clearing: HandClearing): Promise<void> {
  const { state, events, now, requestedBy, journal, onEntered } = clearing;
  const humanStationHashes = await humanOpenStationHashes(clearing, run.id);
  const other = run.finishedAt && run.subjectKey !== null ? openRunBySubject(state, run.repo, run.subjectKey) : undefined;

  enforce(!other, `run "${run.id}" cannot reopen: run "${other?.run.id}" is open on its subject "${run.subjectKey}"`);
  const reopenedRun = reopenStored(state, run.id);

  if (reopenedRun) appendToJournal(journal, run.id, { kind: "run_reopened" }, { enteredAt: now(), onEntered });
  const closed = visitsOfRun(state, run.id).filter((visit) => isClosedByHand(visit, { reopened: reopenedRun !== null, humanStationHashes }));

  closed.forEach((visit) => {
    Object.assign(visit, { report: { outcome: "cancelled" }, finishedAt: now() });
    appendToJournal(journal, run.id, { kind: "visit_reported", visitId: visit.id }, { enteredAt: now(), onEntered });
  });
  if (!reopenedRun) return;
  await noteMissingCost({ events, records: clearing.records, visits: closed.map(visitOf), runById: async () => reopenedRun });
  await events.enqueue(runReopenedEvent(reopenedRun, requestedBy));
}

function reopenStored(state: MemoryRunState, runId: string): Run | null {
  const stored = storedRunOf(state, runId);
  const next = reopened(stored.run);

  if (!next) return null;
  Object.assign(stored.run, next);

  return structuredClone(stored.run);
}

async function humanOpenStationHashes({ state, definitions }: HandClearing, runId: string): Promise<Set<string>> {
  const hashes = new Set(visitsOfRun(state, runId).flatMap((visit) => (visit.report === null && visit.stationHash !== null ? [visit.stationHash] : [])));
  const stations = await Promise.all([...hashes].map(async (hash) => ({ hash, station: await definitions.byHashOnly<StationBody>("station", hash) })));

  return new Set(stations.filter(({ station }) => station?.body.kind === "human").map(({ hash }) => hash));
}
