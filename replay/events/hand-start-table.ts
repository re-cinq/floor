// From each rule that fires in hand-start.maude to what does it: the loss of an ack, time passing, the dispatcher, the cancel route and the run store's report.
import type { FloorBackend } from "../floor.js";
import { HandStartReplay } from "./hand-start-replay.js";

export function handStartTable(backend: FloorBackend) {
  let replay: HandStartReplay;

  const start = async (handAckLossLeft: boolean[]) => {
    replay = await HandStartReplay.open(backend, handAckLossLeft);
  };

  return { read: () => replay.facts(), table: { start, ...stepsOn(() => replay) } };
}

function stepsOn(replay: () => HandStartReplay) {
  const eventsHandStartLosesAck = () => replay().loseAck();
  const eventsUnackedHandStartComesAgain = () => replay().comeAgain();
  const personStartsNodeByHand = () => replay().handleAgain();
  const personCancelsRun = () => replay().cancel();
  const secondReportsSuccess = (round: number) => replay().report("success", round);
  const secondReportsFailed = (round: number) => replay().report("failed", round);

  return {
    "events-hand-start-loses-ack": eventsHandStartLosesAck,
    "events-unacked-hand-start-comes-again": eventsUnackedHandStartComesAgain,
    "person-starts-node-by-hand": personStartsNodeByHand,
    "person-cancels-run": personCancelsRun,
    "second-reports-success": secondReportsSuccess,
    "second-reports-failed": secondReportsFailed,
  };
}
