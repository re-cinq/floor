// From each rule of unclaimed.maude to the step of the replay that does it; the model's other rules have no step.
import type { FloorBackend } from "../blobs/floor.js";
import type { ModelVisit } from "./unclaimed-facts.js";
import { UnclaimedReplay } from "./unclaimed-replay.js";

export function unclaimedTable(backend: FloorBackend) {
  let replay: UnclaimedReplay;

  const start = async (visitDispatch: [ModelVisit, string][], routingExtraLeft: unknown[], sweepFailBackLeft: unknown[]) => {
    const [visit] = visitDispatch[0]!;

    replay = await UnclaimedReplay.open(backend, { visit, claimLeft: routingExtraLeft.length > 0, failBackLeft: sweepFailBackLeft.length > 0 });
  };

  const tick = () => replay.tick();
  const claim = () => replay.claim();
  const failBack = () => replay.failBack();
  const sweep = () => replay.sweep();

  return {
    read: () => replay.read(),
    table: {
      start,
      "time-passes": tick,
      "routing-worker-claims-dispatch": claim,
      "sweep-worker-fails-dispatch-back": failBack,
      "sweep-fails-unclaimed-visit": sweep,
    },
  };
}
