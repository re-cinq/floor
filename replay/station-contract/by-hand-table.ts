// From each rule that fires in by-hand.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { ByHandReplay } from "./by-hand-replay.js";

export function byHandReplays(backend: FloorBackend) {
  let replay: ByHandReplay;

  const start = async (reopenLeft: string[]) => {
    replay = await ByHandReplay.open(backend, reopenLeft);
  };

  const current = () => replay;

  return { read: () => replay.read(), table: { start, ...handSteps(current), ...walkSteps(current) } };
}

function handSteps(replay: () => ByHandReplay) {
  const checker = () => replay().startByHand("checker");
  const second = () => replay().startByHand("second");

  return { "contract-person-starts-checker-by-hand": checker, "person-starts-node-by-hand": second };
}

function walkSteps(replay: () => ByHandReplay) {
  const succeeds = () => replay().report("success");
  const fails = () => replay().report("failed");
  const cancels = () => replay().cancel();

  return { "second-reports-success": succeeds, "second-reports-failed": fails, "person-cancels-run": cancels };
}
