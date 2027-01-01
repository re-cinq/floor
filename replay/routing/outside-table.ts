// From each rule that fires in the outside models to the event the replay posts for it.
import type { Harness } from "../ending/world.js";
import { OutsideReplay, type Call } from "./outside-replay.js";
import type { World } from "./outside-worlds.js";

type Replayed = () => OutsideReplay;

export function outsideTable(harness: Harness, world: World) {
  let replay: OutsideReplay;

  const replayed = () => replay;

  const start = async () => {
    replay = await OutsideReplay.open(harness, world);
  };

  const cancel = (run: string) => replay.cancel(run);
  const steps = WORLD_STEPS[world](replayed);

  return { read: () => replay.read(), table: { start, "person-cancels-run": cancel, ...steps } };
}

const WORLD_STEPS = { unheld: unheldSteps, answering: answeringSteps, redelivery: redeliverySteps };

function unheldSteps(replayed: Replayed) {
  const reportByRunId = (run: string) => replayed().reportByRunId(run);
  const noteUnknownRun = (run: string) => replayed().noteUnknownRun(run);

  return { ...outsideSteps(replayed), "routing-event-report-finds-no-visit": reportByRunId, "routing-event-names-unknown-run": noteUnknownRun };
}

function answeringSteps(replayed: Replayed) {
  const answerBySubject = () => replayed().answerBySubject();
  const answerByRunId = (call: Call) => replayed().answerByRunId(call);

  return { ...outsideSteps(replayed), "routing-event-answers-for-person": answerBySubject, "routing-event-answers-and-starts-lines": answerByRunId };
}

function outsideSteps(replayed: Replayed) {
  const startNamingIteration = (run: string) => replayed().startNamingIteration(run);
  const noteOnSubject = () => replayed().noteOnSubject();
  const noteBadRun = () => replayed().noteBadRun();

  return {
    "routing-stray-start-refused": startNamingIteration,
    "routing-walk-start-refused-on-finished-run": startNamingIteration,
    "routing-event-finds-no-open-run": noteOnSubject,
    "routing-event-names-run-badly": noteBadRun,
  };
}

function redeliverySteps(replayed: Replayed) {
  const startByHand = (station: string) => replayed().startByHand(station);
  const redeliver = (call: Call) => replayed().redeliver(call);

  return {
    "routing-hand-start-closes-human-visit": startByHand,
    "routing-hand-start-redelivered": redeliver,
    "routing-hand-start-redelivered-after-report": redeliver,
    ...walkSteps(replayed),
  };
}

function walkSteps(replayed: Replayed) {
  const succeedFirst = (run: string) => replayed().report("first", "success", run);
  const failFirst = (run: string) => replayed().report("first", "failed", run);
  const succeedSecond = (run: string) => replayed().report("second", "success", run);
  const failSecond = (run: string) => replayed().report("second", "failed", run);

  return {
    "first-reports-success": succeedFirst,
    "first-fails-and-is-tried-again": failFirst,
    "second-reports-success": succeedSecond,
    "second-reports-failed": failSecond,
  };
}
