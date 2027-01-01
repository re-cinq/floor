// From each rule of fallback.maude to the step of the replay that does it; the test file says why another has none. The first end posted again is the same call as the first end, so those two rules share it.
import type { FloorBackend } from "../floor.js";
import type { ModelVisit } from "./fallback-facts.js";
import { FallbackReplay } from "./fallback-replay.js";

export function fallbackTable(backend: FloorBackend) {
  let replay: FallbackReplay;

  // A start with no Agent resource is the one whose two runs have both ended.
  const start = async (visit: [ModelVisit, string][], agentResource: ModelVisit[], sinkRepeatLeft: ModelVisit[], settledReportLeft: string[]) => {
    const replayed = visit.map(([named]) => named).find((named) => named.stationRun[2] === 1)!;

    replay = await FallbackReplay.open(backend, replayed, { sinkRepeatLeft, settledReportLeft });
    if (agentResource.length === 0) await replay.bothRunsFail();
  };

  return {
    read: () => replay.read(),
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => FallbackReplay) {
  const firstRunEnds = (visit: ModelVisit) => replay().firstRunEnds(visit);
  const runFails = (visit: ModelVisit) => replay().runFails(visit);

  const succeeds = () => replay().succeed();
  const reports = (nodeId: string, outcome: string, produced?: Record<string, string>) => () => replay().report(nodeId, outcome, produced);
  const fails = () => replay().fail();
  const cancelsRun = () => replay().cancel();

  return {
    "sink-waits-for-fallback-run": firstRunEnds,
    "sink-first-end-posted-again": firstRunEnds,
    "sink-fallback-run-fails": runFails,
    "sink-phase-fails": runFails,
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": reports("first", "success", { draft: "text" }),
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancelsRun,
  };
}
