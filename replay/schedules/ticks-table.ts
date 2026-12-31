// From each rule of ticks.maude to the call that does it: the loop's claim and handling of a tick, a visit's post under a key, and the delete route.
import type { FloorBackend } from "../blobs/floor.js";
import { TicksReplay } from "./ticks-replay.js";

export function ticksTable(backend: FloorBackend) {
  let replay: TicksReplay;

  const start = async (keyPostLeft: string[]) => {
    replay = await TicksReplay.open(backend, keyPostLeft);
  };

  return {
    read: () => replay.facts(),
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => TicksReplay) {
  const claim = (moment: number) => replay().claim(moment);
  const refuse = (moment: number) => replay().refuse(moment);
  const failAfterNext = (moment: number) => replay().failAfterNext(moment);
  const postUnderTickKey = (schedule: string, moment: number) => replay().postUnderTickKey(schedule, moment);
  const remove = () => replay().remove();

  return {
    "schedule-tick-is-claimed": claim,
    "schedule-tick-is-refused": refuse,
    "schedule-tick-fails-and-waits": failAfterNext,
    "visit-posts-under-tick-key": postUnderTickKey,
    "schedule-is-deleted": remove,
  };
}
