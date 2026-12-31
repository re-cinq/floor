// From each rule that fires in beginning.maude to the step of the replay that does it.
import { BeginningReplay, type Given } from "./beginning-replay.js";
import type { Harness } from "./world.js";

export function beginningTable(harness: Harness) {
  let replay: BeginningReplay;

  const start = async (idleRun: Given["idleRun"], oneNodeStart: Given["oneNodeStart"], startArrived: Given["startArrived"]) => {
    replay = await BeginningReplay.open(harness, { idleRun, oneNodeStart, startArrived });
  };

  const startOneNode = () => replay.startOneNode();
  const startOnSubject = (key: string) => replay.startOnSubject(key);
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "start-begins-run-of-one-node-line": startOneNode,
      "start-begins-run": startOnSubject,
      "person-cancels-run": cancel,
    },
  };
}
