import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { journalBackends } from "./journal-floor.js";
import { JournalReplay } from "./journal-replay.js";

afterAll(() => Promise.all(journalBackends.map((backend) => backend.close())));

describe.each(journalBackends)("a run from before the journal, on $name", (backend) => {
  let replay: JournalReplay;

  const start = async (runBeforeJournal: string[]) => {
    replay = await JournalReplay.beforeJournal(backend, runBeforeJournal[0]!);
  };

  testModel({ checkFile: new URL("before-journal.maude", import.meta.url), module: "COSTS-BEFORE-JOURNAL-REPLAY" }, { start }, () => replay.read());
});
