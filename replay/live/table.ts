// From each rule these replays fire to the step that does it. Rules that are one call of the code share one function, and every replay starts on a floor of its own.
import { afterAll } from "vitest";
import { LiveReplay, type Given } from "./replay.js";

export function liveTable() {
  let replay: LiveReplay | undefined;

  const now = () => replay!;

  const open = async (given: Partial<Given> & Pick<Given, "run" | "visit">) => {
    await replay?.close();
    replay = await LiveReplay.open({ liveDial: [], liveSocket: [], liveSlow: [], liveSilent: [], liveLoud: [], liveMishapLeft: [], liveLateReportLeft: [], ...given });
  };

  afterAll(async () => void (await replay?.close()));

  return { open, read: () => now().read(), ...viewerSteps(now), ...floorSteps(now) };
}

/** The steps a viewer takes, or the floor takes on one viewer's connection. */
function viewerSteps(now: () => LiveReplay) {
  return {
    dial: (viewer: string) => now().dial(viewer),
    readRun: (viewer: string) => now().readRun(viewer),
    sendEntry: (viewer: string) => now().sendEntry(viewer),
    end: (viewer: string) => now().readPastTheEnd(viewer),
    comeBack: (viewer: string, cursor: number) => now().comeBack(viewer, cursor),
    connectAgain: (viewer: string, cursor: number) => now().connectAfterSettling(viewer, cursor),
  };
}

/** The steps of the run and the mishaps of the floor. */
function floorSteps(now: () => LiveReplay) {
  return {
    succeed: () => now().report("success"),
    fail: () => now().report("failed"),
    cancel: () => now().cancel(),
    sweep: () => now().sweep(),
    stopFloor: () => now().stopFloor(),
    failRead: (viewer: string) => now().failRead(viewer),
    readSlowly: (viewer: string) => now().readSlowly(viewer),
    leavePingUnanswered: (viewer: string) => now().leavePingUnanswered(viewer),
    sayTooMuch: (viewer: string) => now().sayTooMuch(viewer),
  };
}
