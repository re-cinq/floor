// From each rule that fires in missing.maude to the step of the replay that does it.
import type { CostHarness } from "./missing-facts.js";
import { MissingReplay, type Given, type ModelVisit } from "./missing-replay.js";

export function missingTable(harness: CostHarness) {
  let replay: MissingReplay;

  // testModel reads the facts to hand over from the names of the parameters.
  // eslint-disable-next-line max-params
  const start = async (run: Given["run"], settledReportLeft: Given["settledReportLeft"], costCallLeft: Given["costCallLeft"], costReplayLeft: ModelVisit[], costTwinLeft: Given["costTwinLeft"]) => {
    replay = await MissingReplay.open(harness, { run, settledReportLeft, costCallLeft, costReplayLeft, costTwinLeft });
  };

  return {
    read: () => replay.read(),
    table: { start, ...walkSteps(() => replay), ...costSteps(() => replay) },
  };
}

function walkSteps(replay: () => MissingReplay) {
  const firstSucceeds = () => replay().report("first", "success");
  const firstFails = () => replay().report("first", "failed");
  const secondSucceeds = () => replay().report("second", "success");
  const secondFails = () => replay().report("second", "failed");

  return {
    "first-reports-success": firstSucceeds,
    "first-fails-and-is-tried-again": firstFails,
    "first-fails-past-iteration-max": firstFails,
    "second-reports-success": secondSucceeds,
    "second-reports-failed": secondFails,
  };
}

function costSteps(replay: () => MissingReplay) {
  const startSecond = () => replay().startSecondByHand();
  const callModel = (call: ModelVisit, model: string) => replay().callModel(call, model);
  const replayReport = () => replay().replayReport();
  const putTwin = () => replay().putTwin();
  const cancel = () => replay().cancel();

  return {
    "person-cancels-run": cancel,
    "person-starts-node-by-hand": startSecond,
    "cost-model-call-recorded": callModel,
    "cost-report-replayed": replayReport,
    "cost-twin-station-put": putTwin,
    ...lateSteps(replay),
  };
}

function lateSteps(replay: () => MissingReplay) {
  const reportLate = (call: ModelVisit) => replay().reportOnCancelled(call, "success");
  const failLate = (call: ModelVisit) => replay().reportOnCancelled(call, "failed");

  return { "report-arrives-on-settled-run": reportLate, "report-fails-on-settled-run": failLate };
}
