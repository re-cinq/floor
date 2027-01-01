// From each rule of late-calls.maude to the step of the replay that does it. Every replay starts on a queue of its own.
import type { QueueBackend } from "../event-queues.js";
import { LateCallsReplay, type Visit } from "./late-calls-replay.js";

export function lateCallsTable(backend: QueueBackend) {
  let replay: LateCallsReplay;

  const start = async (olderSdk: string[], lateCallLeft: boolean[], visitDispatch: [Visit, string][]) => {
    replay = await LateCallsReplay.open(backend, { visit: visitDispatch[0]![0], olderSdk, lateCallLeft: lateCallLeft.length > 0 });
  };

  return {
    read: () => replay.read(),
    table: { start, ...stepsOn(() => replay) },
  };
}

/** Rules that are one call of the queue share one function, so that testModel knows a call one of them allows is not forbidden by another. */
function stepsOn(replay: () => LateCallsReplay) {
  return { ...claimSteps(replay), ...passingSteps(replay), ...settleSteps(replay) };
}

function claimSteps(replay: () => LateCallsReplay) {
  const claim = (worker: string) => replay().claim(worker);

  return { "dispatch-worker-claims": claim, "dispatch-stale-claim-is-taken": claim };
}

/** The steps in which a handler is at work and time passes. */
function passingSteps(replay: () => LateCallsReplay) {
  const startHandler = (worker: string) => replay().handlerStarts(worker);
  const ageClaim = (worker: string) => replay().claimAges(worker);
  const loseRenewals = (worker: string) => replay().renewalsAreLost(worker);

  return { "dispatch-slow-handler-starts": startHandler, "dispatch-claim-grows-stale": ageClaim, "dispatch-renewals-are-lost": loseRenewals };
}

function settleSteps(replay: () => LateCallsReplay) {
  const ack = (worker: string) => replay().ack(worker);
  const failBack = (worker: string) => replay().failBack(worker);
  const failForGood = (worker: string) => replay().failForGood(worker);
  const ackDead = () => replay().ackDeadDispatch();

  return {
    "dispatch-service-runs-handler": ack,
    "dispatch-service-handler-throws": ack,
    "dispatch-former-holder-acks": ack,
    "dispatch-launch-fails-back": failBack,
    "dispatch-service-loses-floor": failBack,
    "dispatch-former-holder-fails-back": failBack,
    "dispatch-fails-for-good": failForGood,
    "dispatch-former-holder-fails-for-good": failForGood,
    "dispatch-ack-of-dead-changes-nothing": ackDead,
  };
}
