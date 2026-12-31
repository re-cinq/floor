// From each rule that fires in by-hand.maude to the step of the replay that does it.
import { ByHandReplay, type Given, type HeldRun } from "./by-hand-replay.js";
import type { Harness } from "./world.js";

export function byHandTable(harness: Harness) {
  let replay: ByHandReplay;

  const start = async (run: HeldRun[], runAbout: Given["runAbout"], handAtExitLeft: Given["handAtExitLeft"], reopenLeft: Given["reopenLeft"]) => {
    replay = await ByHandReplay.open(harness, { run, runAbout, handAtExitLeft, reopenLeft });
  };

  const startExit = () => replay.startExitByHand();
  const startSecond = () => replay.startSecondByHand();
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "person-starts-exit-by-hand": startExit,
      "person-starts-node-by-hand": startSecond,
      "person-cancels-run": cancel,
    },
  };
}
