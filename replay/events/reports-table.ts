// From each rule of reports.maude to the post that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../blobs/floor.js";
import { ReportsReplay, type ModelVisit } from "./reports-replay.js";

export function reportsTable(backend: FloorBackend) {
  let replay: ReportsReplay;

  const start = async (visit: [ModelVisit, string][], reportPostLeft: ModelVisit[]) => {
    replay = await ReportsReplay.open(backend, visit[0]![0], reportPostLeft);
  };

  const postReport = (call: ModelVisit) => replay.postReport(call);
  const askForReportKey = (call: ModelVisit) => replay.askForReportKey(call);

  return {
    read: () => replay.facts(),
    table: { start, "events-report-is-posted": postReport, "events-other-event-asks-for-report-key": askForReportKey },
  };
}
