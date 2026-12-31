// From each rule that fires in refused-by-hand.maude to the step of the replay that does it.
import { RefusedByHandReplay } from "./refused-by-hand-replay.js";
import type { Harness } from "./world.js";

export function refusedByHandTable(harness: Harness) {
  let replay: RefusedByHandReplay;

  const start = async (routingHandLeft: string[], visit: [unknown, string][]) => {
    replay = await RefusedByHandReplay.open(harness, routingHandLeft, visit.length > 1 ? "first" : "reviewer");
  };

  const startByHand = (station: string) => replay.startByHand(station);
  const succeedSecond = () => replay.report("second", "success");
  const failSecond = () => replay.report("second", "failed");
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "routing-hand-start-closes-human-visit": startByHand,
      "second-reports-success": succeedSecond,
      "second-reports-failed": failSecond,
      "person-cancels-run": cancel,
    },
  };
}
