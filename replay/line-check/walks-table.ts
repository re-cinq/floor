// From each rule that fires in walks.maude to the step of the replay that does it, and from routeAccepts to the put of the line.
import type { FloorBackend } from "./floor.js";
import { WalksReplay, routeAccepts, type Waiting } from "./walks-replay.js";

export function walksTable(backend: FloorBackend) {
  let replay: WalksReplay;

  const start = async (lineStartLeft: Waiting) => {
    replay = await WalksReplay.open(backend, lineStartLeft);
  };

  const startRun = (run: string, line: string) => replay.startRun(run, line);
  const reportSuccess = (station: string, round: number) => replay.report(station, round, "success");
  const reportFailed = (station: string, round: number) => replay.report(station, round, "failed");
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "line-check-run-starts": startRun,
      "line-check-visit-reports-success": reportSuccess,
      "line-check-visit-reports-failed": reportFailed,
      "person-cancels-run": cancel,
      routeAccepts: (line: string) => routeAccepts(backend, line),
    },
  };
}
