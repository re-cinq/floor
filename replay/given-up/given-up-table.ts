// From each rule of given-up.maude to the step of the replay that does it; the test file says why the others have none.
import type { FloorBackend } from "./given-up-floor.js";
import { GivenUpReplay, type Given } from "./given-up-replay.js";
import type { ModelVisit } from "./given-up-facts.js";
import { resultText } from "../dispatch/listed-facts.js";

type Standing = Given["standing"];

export function givenUpTable(backend: FloorBackend) {
  let replay: GivenUpReplay;

  const start = async (visitDispatch: [ModelVisit, Standing][], briefUngrantable: unknown[], run: [string, string, unknown][]) => {
    const [visit, standing] = visitDispatch[0]!;

    replay = await GivenUpReplay.open(backend, {
      visit,
      standing,
      withheld: briefUngrantable.length > 0,
      cancelled: run[0]![2] !== "open",
    });
  };

  return {
    read: () => replay.read(),
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => GivenUpReplay) {
  return { ...claimSteps(replay), ...workerSteps(replay), ...runSteps(replay), ...podSteps(replay) };
}

/** The three rules of a launch that fails are one call: the worker asks for the brief and the floor's answer decides which it is. */
function claimSteps(replay: () => GivenUpReplay) {
  const claim = () => replay().claim();
  const claimAges = () => replay().claimAges();
  const launchFails = () => replay().answer("fails");

  return {
    "dispatch-worker-claims": claim,
    "dispatch-stale-claim-is-taken": claim,
    "dispatch-claim-grows-stale": claimAges,
    "dispatch-launch-fails-back": launchFails,
    "pod-visit-is-given-up-on-withheld-brief": launchFails,
    "dispatch-acked-for-ended-visit": launchFails,
  };
}

function workerSteps(replay: () => GivenUpReplay) {
  const launches = () => replay().answer("succeeds");
  const failForGood = () => replay().failForGood();
  const stopWorker = () => replay().stopWorker();

  return {
    "dispatch-cluster-agent-creates-agent": launches,
    "dispatch-fails-for-good": failForGood,
    "sweep-worker-gives-visit-up": failForGood,
    "dispatch-cluster-agent-stops": stopWorker,
  };
}

function runSteps(replay: () => GivenUpReplay) {
  const succeeds = () => replay().report("success");
  const fails = () => replay().report("failed");
  const cancels = () => replay().cancel();
  const sweeps = () => replay().sweep();

  return {
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "first-fails-and-is-tried-again": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancels,
    "sweep-fails-given-up-visit": sweeps,
  };
}

function podSteps(replay: () => GivenUpReplay) {
  // An agent that fails its visit wrote no draft.
  const endsWithDraft = (text: string) => () => replay().agentEndsWithDraft(text);
  const endsWithout = (text: string) => () => replay().agentEnds(text);

  return {
    "dispatch-agent-ends-with-node-result": endsWithout(resultText("failed", "succeeded")),
    "dispatch-agent-ends-with-review-result": endsWithDraft(resultText("absent", "succeeded")),
    "dispatch-agent-ends-with-no-marker": endsWithDraft(resultText("absent", "absent")),
    "dispatch-agent-ends-with-unreadable-marker": endsWithout(resultText("unreadable", "succeeded")),
    "dispatch-agent-ends-with-success-marker": endsWithDraft(resultText("succeeded", "absent")),
  };
}
