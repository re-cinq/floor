// From each rule of unclaimed.maude to the step of the replay that does it; the test file says why another has none.
import type { FloorBackend } from "../blobs/floor.js";
import type { ModelVisit } from "./unclaimed-facts.js";
import { UnclaimedReplay } from "./unclaimed-replay.js";

export function unclaimedTable(backend: FloorBackend) {
  let replay: UnclaimedReplay;

  const start = async (visitDispatch: [ModelVisit, string][], routingExtraLeft: unknown[], sweepFailBackLeft: unknown[], settledReportLeft: string[]) => {
    const [visit] = visitDispatch[0]!;

    replay = await UnclaimedReplay.open(backend, { visit, claimLeft: routingExtraLeft.length > 0, failBackLeft: sweepFailBackLeft.length > 0, settledReportLeft });
  };

  return {
    read: () => replay.read(),
    table: { start, ...workerSteps(() => replay), ...runSteps(() => replay) },
  };
}

function workerSteps(replay: () => UnclaimedReplay) {
  const claim = () => replay().claim();
  const failBack = () => replay().failBack();
  const giveUp = () => replay().giveUp();

  return {
    "routing-worker-claims-dispatch": claim,
    "sweep-worker-fails-dispatch-back": failBack,
    "sweep-worker-gives-visit-up": giveUp,
  };
}

function runSteps(replay: () => UnclaimedReplay) {
  const tick = () => replay().tick();
  const sweep = () => replay().sweep();
  const succeeds = () => replay().report("success", { draft: "text" });
  const fails = () => replay().report("failed");
  const cancelsRun = () => replay().cancel();
  const followerStarts = () => replay().startFollower();

  return {
    "time-passes": tick,
    "sweep-fails-unclaimed-visit": sweep,
    "sweep-fails-given-up-visit": sweep,
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "first-fails-and-is-tried-again": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancelsRun,
    "routing-follower-line-starts": followerStarts,
  };
}
