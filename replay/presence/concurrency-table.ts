// The rules of concurrency.maude are the dispatcher's handling of the start and of the late report, and an append to the journal.
import type { FloorBackend } from "../floor.js";
import { ConcurrencyReplay, type ModelVisit } from "./concurrency-replay.js";

export function concurrencyTable(backend: FloorBackend) {
  let replay: ConcurrencyReplay;

  const start = async (run: unknown[], visits: [ModelVisit, string][], lateReportLeft: boolean[]) => {
    replay = await ConcurrencyReplay.open(backend, visits[0]![0], lateReportLeft);
  };

  return { read: () => replay.facts(), table: { start, ...stepsOn(() => replay) } };
}

function stepsOn(replay: () => ConcurrencyReplay) {
  const concurrencyStartEventIsRedelivered = () => replay().redeliverStart();
  const concurrencyLateReportIsTurnedAway = () => replay().handleLateReport();
  const concurrencyJournalEntryIsNumbered = () => replay().writeEntry();

  return {
    "concurrency-start-event-is-redelivered": concurrencyStartEventIsRedelivered,
    "concurrency-late-report-is-turned-away": concurrencyLateReportIsTurnedAway,
    "concurrency-journal-entry-is-numbered": concurrencyJournalEntryIsNumbered,
  };
}
