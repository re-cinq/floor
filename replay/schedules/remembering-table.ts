// From each rule that fires in remembering.maude to what does it: the loop's claim and handling, the start routes, the run store's routing of a held start and the cancel route.
import type { FloorBackend } from "../floor.js";
import { RememberingReplay, type Given } from "./remembering-replay.js";

export function rememberingTable(backend: FloorBackend) {
  let replay: RememberingReplay;

  const start = async (run: Given["run"], idleRun: string[], schedule: Given["schedule"], settledStartLeft: string[]) => {
    replay = await RememberingReplay.open(backend, { run, idleRun, schedule, settledStartLeft });
  };

  return {
    read: () => replay.facts(),
    table: { start, ...tickSteps(() => replay), ...startSteps(() => replay) },
  };
}

function tickSteps(replay: () => RememberingReplay) {
  const scheduleTickIsClaimed = (moment: number) => replay().ticks.claim(moment);
  const scheduleTickStartsLine = (moment: number) => replay().ticks.handleTick(moment);
  const scheduleExtraTickStartsLine = () => replay().ticks.handleExtra();
  const lineStartsOnScheduledRunSettling = () => replay().ticks.handleSettled();

  return {
    "schedule-tick-is-claimed": scheduleTickIsClaimed,
    "schedule-tick-starts-line": scheduleTickStartsLine,
    "schedule-extra-tick-starts-line": scheduleExtraTickStartsLine,
    "line-starts-on-scheduled-run-settling": lineStartsOnScheduledRunSettling,
  };
}

// Rules that one call does share its function, which is how testModel knows that it is forbidden only where the model allows neither.
function startSteps(replay: () => RememberingReplay) {
  const serviceStarts = () => replay().serviceStarts();
  const route = () => replay().route();
  const cancel = () => replay().cancel();

  return {
    "scheduled-run-starts-as-service": serviceStarts,
    "start-arrives-for-subject": serviceStarts,
    "start-begins-run": route,
    "start-joins-open-run": route,
    "person-cancels-run": cancel,
  };
}
