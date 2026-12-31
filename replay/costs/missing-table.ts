// From each rule that fires in missing.maude to the step of the replay that does it.
import type { CostHarness } from "./missing-facts.js";
import { MissingReplay, type Given, type ModelVisit } from "./missing-replay.js";

export function missingTable(harness: CostHarness) {
  let replay: MissingReplay;

  const start = async (settledReportLeft: Given["settledReportLeft"], costCallLeft: Given["costCallLeft"], costReplayLeft: ModelVisit[], costTwinLeft: Given["costTwinLeft"]) => {
    replay = await MissingReplay.open(harness, { settledReportLeft, costCallLeft, costReplayLeft, costTwinLeft });
  };

  return {
    read: () => replay.read(),
    table: { start, ...walkSteps(() => replay), ...costSteps(() => replay) },
  };
}

function walkSteps(replay: () => MissingReplay) {
  const secondSucceeds = () => replay().report("second", "success");
  const secondFails = () => replay().report("second", "failed");

  return {
    "second-reports-success": secondSucceeds,
    "second-reports-failed": secondFails,
  };
}

function costSteps(replay: () => MissingReplay) {
  const cancel = () => replay().cancel();
  const startSecond = () => replay().startSecondByHand();
  const callModel = (call: ModelVisit, model: string) => replay().callModel(model);
  const replayReport = () => replay().replayReport();
  const putTwin = () => replay().putTwin();
  const reportLate = (call: ModelVisit) => replay().reportOnCancelled(call);

  return {
    "person-cancels-run": cancel,
    "person-starts-node-by-hand": startSecond,
    "cost-model-call-recorded": callModel,
    "cost-report-replayed": replayReport,
    "cost-twin-station-put": putTwin,
    "report-arrives-on-settled-run": reportLate,
  };
}
