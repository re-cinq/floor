// From each rule that fires in ceiling.maude to the step of the replay that does it.
import { CeilingReplay, type Given } from "./ceiling-replay.js";
import type { Harness } from "./world.js";

export function ceilingTable(harness: Harness) {
  let replay: CeilingReplay;

  const start = async (visit: Given["visit"], unattendedVisits: Given["unattendedVisits"]) => {
    replay = await CeilingReplay.open(harness, { visit, unattendedVisits });
  };

  const succeeds = () => replay.reportSecond("success");
  const fails = () => replay.reportSecond("failed");
  const cancel = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "second-reports-success": succeeds,
      "second-reports-failed": fails,
      "person-cancels-run": cancel,
    },
  };
}
