// From each rule that fires in beside.maude to the step of the replay that does it.
import { BesideReplay } from "./beside-replay.js";
import type { Harness } from "./world.js";

export function besideTable(harness: Harness) {
  let replay: BesideReplay;

  const start = async () => {
    replay = await BesideReplay.open(harness);
  };

  return { read: () => replay.read(), table: { start, ...steps(() => replay) } };
}

function steps(replayed: () => BesideReplay) {
  const startBeside = (round: number) => replayed().startFirstBeside(round);
  const succeedFirst = (round: number) => replayed().report("first", round, "success");
  const failFirst = (round: number) => replayed().report("first", round, "failed");
  const succeedSecond = (round: number) => replayed().report("second", round, "success");
  const failSecond = (round: number) => replayed().report("second", round, "failed");
  const cancel = () => replayed().cancel();

  return {
    "person-starts-first-beside-open-visit": startBeside,
    "first-reports-success": succeedFirst,
    "first-fails-and-is-tried-again": failFirst,
    "first-fails-past-iteration-max": failFirst,
    "second-reports-success": succeedSecond,
    "second-reports-failed": failSecond,
    "person-cancels-run": cancel,
  };
}
