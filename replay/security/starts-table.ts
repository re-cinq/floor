// From each rule that fires in starts.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { StartsReplay, type ModelVisit } from "./starts-replay.js";

export function startsTable(backend: FloorBackend) {
  let replay: StartsReplay;

  const start = async (settledReportLeft: string[]) => {
    replay = await StartsReplay.open(backend, settledReportLeft);
  };

  const current = () => replay;

  return { read: () => replay.read(), table: { start, ...tokenSteps(current), ...walkSteps(current) } };
}

function tokenSteps(replay: () => StartsReplay) {
  const asks = (visit: ModelVisit) => replay().askBrief(visit);
  const starts = (visit: ModelVisit) => replay().startRun(visit);

  return { "security-brief-mints-visit-token": asks, "security-service-visit-starts-run": starts };
}

function walkSteps(replay: () => StartsReplay) {
  const succeeds = () => replay().report("success");
  const fails = () => replay().report("failed");
  const draftOnly = () => replay().report("success", { draft: "text" });
  const cancels = () => replay().cancel();

  return {
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": draftOnly,
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancels,
  };
}
