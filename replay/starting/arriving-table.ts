// From each rule that fires in arriving.maude to the step of the replay that does it.
import { SUBJECT_ARGS, endingLines } from "../ending/lines.js";
import type { Harness } from "../ending/world.js";
import { ArrivingReplay } from "./arriving-replay.js";

export function arrivingTable(harness: Harness) {
  let replay: ArrivingReplay;

  const start = async () => {
    replay = await ArrivingReplay.open(harness, endingLines(SUBJECT_ARGS).sample!);
  };

  const arrive = () => replay.arrive();
  const handle = () => replay.handle();
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "start-arrives-for-subject": arrive,
      "start-begins-run": handle,
      "start-joins-open-run": handle,
      "person-cancels-run": cancel,
    },
  };
}
