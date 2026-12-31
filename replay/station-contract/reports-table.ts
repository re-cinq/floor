// From each rule of reports.maude to the step of the replay that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../blobs/floor.js";
import { WalkedRun } from "../walked-run.js";
import { ReportsReplay, STATIONS } from "./reports-replay.js";

type ModelStationVisit = { stationRun: [string, string, number] };

export function reportsTable(backend: FloorBackend) {
  let replay: ReportsReplay;

  const start = async (visit: [ModelStationVisit, string][]) => {
    const [modelVisit] = visit[0]!;

    replay = await ReportsReplay.open(backend, modelVisit, STATIONS[modelVisit.stationRun[1]]!);
  };

  return {
    read: () => replay.read(),
    close: async () => {
      await WalkedRun.stopLoop();
      await backend.close();
    },
    table: { start, ...reportSteps(() => replay) },
  };
}

function reportSteps(replay: () => ReportsReplay) {
  const reportsUnlisted = () => replay().report("unlisted");
  const reportsFailed = () => replay().report("failed");
  const reportsCancelled = () => replay().report("cancelled");
  const sendsAgain = () => replay().sendAgain();
  const sendsDifferent = () => replay().sendDifferent();
  const cancelsRun = () => replay().cancelRun();

  return {
    "contract-station-reports-unlisted-outcome": reportsUnlisted,
    "contract-handler-throws-and-reports-failed": reportsFailed,
    "contract-station-reports-cancelled": reportsCancelled,
    "contract-listed-cancelled-is-taken": reportsCancelled,
    "contract-report-is-sent-again": sendsAgain,
    "contract-different-report-arrives": sendsDifferent,
    "person-cancels-run": cancelsRun,
  };
}
