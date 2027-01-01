import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { journalBackends } from "./journal-floor.js";
import { JournalReplay, type ModelVisit } from "./journal-replay.js";

afterAll(() => Promise.all(journalBackends.map((backend) => backend.close())));

describe.each(journalBackends)("the journal of a cancelled run, on $name", (backend) => {
  let replay: JournalReplay;

  const start = async (settledReportLeft: string[], journalSessionLeft: ModelVisit[]) => {
    replay = await JournalReplay.open(backend, settledReportLeft, journalSessionLeft);
  };

  const succeeds = () => replay.report("success");
  const fails = () => replay.report("failed");
  const saves = (call: ModelVisit) => replay.saveSession(call);
  testModel({ checkFile: new URL("journal.maude", import.meta.url), module: "COSTS-JOURNAL-REPLAY" }, { start, "journal-session-record-saved": saves, "report-arrives-on-settled-run": succeeds, "report-fails-on-settled-run": fails }, () => replay.read());
});
