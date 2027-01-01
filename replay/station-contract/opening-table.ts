// From each rule of deadline.maude, opening.maude and fresh.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { FreshReplay } from "./fresh-replay.js";
import { OpeningReplay, type Given, type ModelVisit } from "./opening-replay.js";

export function openingReplays(backend: FloorBackend) {
  let replay: OpeningReplay;

  const open = async (given: Given) => {
    replay = await OpeningReplay.open(backend, given);
  };

  const current = () => replay;

  return { open, read: () => replay.read(), deadline: deadlineSteps(current), walking: walkingSteps(current) };
}

function deadlineSteps(replay: () => OpeningReplay) {
  const passes = (call: ModelVisit) => replay().deadlinePasses(call);

  return { ...sharedSteps(replay), "contract-deadline-passes": passes };
}

function walkingSteps(replay: () => OpeningReplay) {
  const succeeds = () => replay().report("success");
  const fails = () => replay().report("failed");
  const outside = (call: ModelVisit) => replay().agentStatesOutsideEnum(call);
  const draftOnly = () => replay().report("success", { draft: "text" });

  return {
    ...sharedSteps(replay),
    "contract-agent-gives-value-outside-enum": outside,
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": draftOnly,
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
  };
}

function sharedSteps(replay: () => OpeningReplay) {
  const publish = (station: string) => replay().publish(station);
  const cancels = () => replay().cancel();

  return { "contract-station-version-is-published": publish, "person-cancels-run": cancels };
}

export function freshReplays(backend: FloorBackend) {
  let replay: FreshReplay;

  const start = async (settledReportLeft: string[]) => {
    replay = await FreshReplay.open(backend, settledReportLeft);
  };

  const succeeds = () => replay.report("success");
  const fails = () => replay.report("failed");
  const cancels = () => replay.cancel();

  return {
    read: () => replay.read(),
    table: {
      start,
      "first-reports-success": succeeds,
      "report-arrives-on-settled-run": succeeds,
      "first-fails-and-is-tried-again": fails,
      "first-fails-past-iteration-max": fails,
      "report-fails-on-settled-run": fails,
      "person-cancels-run": cancels,
    },
  };
}
