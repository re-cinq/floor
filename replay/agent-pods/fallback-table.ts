// From each fallback rule of fallback.maude to the post that does it. The first end posted again is the same call as the first end, so those two rules share it.
import type { FloorBackend } from "../floor.js";
import type { ModelVisit } from "./fallback-facts.js";
import { FallbackReplay } from "./fallback-replay.js";

export function fallbackTable(backend: FloorBackend) {
  let replay: FallbackReplay;

  // A start with no Agent resource is the one whose two runs have both ended.
  const start = async (visit: [ModelVisit, string][], agentResource: ModelVisit[], sinkRepeatLeft: ModelVisit[]) => {
    const replayed = visit.map(([named]) => named).find((named) => named.stationRun[2] === 1)!;

    replay = await FallbackReplay.open(backend, replayed, sinkRepeatLeft);
    if (agentResource.length === 0) await replay.bothRunsFail();
  };

  const firstRunEnds = (visit: ModelVisit) => replay.firstRunEnds(visit);
  const fallbackRunEnds = (visit: ModelVisit) => replay.fallbackRunEnds(visit);

  return {
    read: () => replay.read(),
    table: {
      start,
      "sink-waits-for-fallback-run": firstRunEnds,
      "sink-first-end-posted-again": firstRunEnds,
      "sink-fallback-run-fails": fallbackRunEnds,
    },
  };
}
