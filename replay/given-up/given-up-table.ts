// From each rule of given-up.maude to the step of the replay that does it; the model's other rules have no step.
import type { FloorBackend } from "./given-up-floor.js";
import { GivenUpReplay, type Given } from "./given-up-replay.js";
import type { ModelVisit } from "./given-up-facts.js";

type Standing = Given["standing"];

export function givenUpTable(backend: FloorBackend) {
  let replay: GivenUpReplay;

  const start = async (visitDispatch: [ModelVisit, Standing][], briefUngrantable: unknown[], run: [string, string, unknown][], sweepFailBackLeft: unknown[]) => {
    const [visit, standing] = visitDispatch[0]!;

    replay = await GivenUpReplay.open(backend, {
      visit,
      standing,
      withheld: briefUngrantable.length > 0,
      cancelled: run[0]![2] !== "open",
      sweepFailBackLeft: sweepFailBackLeft.length > 0,
    });
  };

  return {
    read: () => replay.read(),
    table: { start, ...stepsOn(() => replay) },
  };
}

/** The three rules of a launch that fails are one call: the worker asks for the brief and the floor's answer decides which it is. */
function stepsOn(replay: () => GivenUpReplay) {
  const claim = () => replay().claim();
  const launchFails = () => replay().answer("once");
  const giveUp = () => replay().giveUp();
  const sweep = () => replay().sweep();

  return {
    "dispatch-worker-claims": claim,
    "dispatch-launch-fails-back": launchFails,
    "pod-visit-is-given-up-on-withheld-brief": launchFails,
    "dispatch-acked-for-ended-visit": launchFails,
    "sweep-worker-gives-visit-up": giveUp,
    "sweep-fails-given-up-visit": sweep,
  };
}
