// What the start state of a check file stands for, made by the store and by viewers that really connect: the run walked to its second visit, then settled, swept or reopened, and the viewers already on it.
import { SUBJECT_ARGS, endingLines } from "../ending/lines.js";
import { PERSON, REPO, putLines, reportOnOpenRun, runLoop } from "../ending/world.js";
import type { ReplayedLiveFloor } from "./floor.js";

export interface WalkedTo {
  outcome: "open" | "success" | "cancelled";
  secondFailed: boolean;
  reopened: boolean;
}

export async function startRun(floor: ReplayedLiveFloor): Promise<string> {
  await putLines(floor.harness, endingLines(SUBJECT_ARGS));
  const runs = floor.harness.runs();
  const { run } = await runs.start({ lineId: "sample", repo: REPO, startItems: { ticket: { kind: "value", ref: "one", by: "start" } } });

  await runLoop(floor.harness);
  await reportOnOpenRun(floor.harness, run.id, "first", "success");

  return run.id;
}

/** Takes the walked run as far as it settles; a reopening comes later, once the viewers of the settling are there. */
export async function settleRun(floor: ReplayedLiveFloor, runId: string, { outcome, secondFailed, reopened }: WalkedTo): Promise<void> {
  if (outcome === "success" || reopened) await reportOnOpenRun(floor.harness, runId, "second", "success");
  if (outcome !== "cancelled") return;
  const runs = floor.harness.runs();

  await runs.cancel(runId, "no longer wanted");
  await runLoop(floor.harness);
  if (secondFailed) await floor.sweepADayLater();
}

export async function reopenRun(floor: ReplayedLiveFloor, runId: string): Promise<void> {
  const runs = floor.harness.runs();

  await runs.openVisitByHand(runId, "second", PERSON);
  await runLoop(floor.harness);
}
