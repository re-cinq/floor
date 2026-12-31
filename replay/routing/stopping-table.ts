// From each rule of stopping.maude to the step of the replay that does it. Not read back: startArrived (it only quiets the start rules) and unattendedVisits (stored nowhere).
import { stopDrops } from "./stopping-drops.js";
import type { VisitName } from "./stopping-facts.js";
import { StoppingReplay } from "./stopping-replay.js";
import type { StoreBackend } from "./stopping-stores.js";

export function stoppingTable(backend: StoreBackend) {
  let replay: StoppingReplay;

  const start = async (visit: [VisitName, string][], visitDispatch: [VisitName, string][], agentResource: VisitName[], routingReportLeft: true[]) => {
    replay = await StoppingReplay.open(backend, { visit, visitDispatch, agentResource, routingReportLeft });
  };

  const routingStopDrops = (run: string, soup: Record<string, unknown[]>) => stopDrops(backend, run, soup);

  return {
    read: () => replay.read(),
    table: { start, routingStopDrops, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => StoppingReplay) {
  const cancel = () => replay().cancel();
  const claimDispatch = (call: VisitName) => replay().claimDispatch(call);
  const postReport = (call: VisitName) => replay().postReport(call);
  const writeReport = () => replay().writeReport();
  const handleStarted = () => replay().handleRunStarted();
  const startFollower = () => replay().startFollower();

  return {
    "person-cancels-run": cancel,
    "routing-worker-claims-dispatch": claimDispatch,
    "routing-report-is-queued": postReport,
    "routing-loop-writes-queued-report": writeReport,
    "routing-loop-handles-run-event": handleStarted,
    "routing-follower-line-starts": startFollower,
    ...abortSteps(replay),
  };
}

function abortSteps(replay: () => StoppingReplay) {
  const holderClaims = (call: VisitName) => replay().holderClaimsAbort(call);
  const otherClaims = (call: VisitName) => replay().otherClaimsAbort(call);

  return { "routing-holder-claims-abort": holderClaims, "routing-other-worker-claims-abort": otherClaims };
}
