// From each rule that fires in puts.maude to the call that does it: the schedule routes, where a put and the same put sent again are one call, and the loop's claim and handling of a tick.
import type { FloorBackend } from "../blobs/floor.js";
import { PutsReplay, type Given } from "./puts-replay.js";

export function putsTable(backend: FloorBackend) {
  let replay: PutsReplay;

  const start = async (scheduleUnmade: Given["scheduleUnmade"], triggerLeft: Given["triggerLeft"]) => {
    replay = await PutsReplay.open(backend, { scheduleUnmade, triggerLeft });
  };

  return {
    read: () => replay.facts(),
    table: { start, ...stepsOn(() => replay) },
  };
}

function stepsOn(replay: () => PutsReplay) {
  return { ...routeSteps(replay), ...tickSteps(replay) };
}

function routeSteps(replay: () => PutsReplay) {
  const make = () => replay().make();
  const makeUnnamed = () => replay().makeUnnamed();
  const putNewBody = () => replay().putNewBody();
  const putHalfway = () => replay().putHalfway();
  const remove = () => replay().remove();

  return {
    "schedule-is-made": make,
    "schedule-with-empty-name-is-refused": makeUnnamed,
    "schedule-is-put-again": putNewBody,
    "schedule-put-is-sent-again": putNewBody,
    "schedule-put-fails-halfway": putHalfway,
    "schedule-is-deleted": remove,
  };
}

function tickSteps(replay: () => PutsReplay) {
  const trigger = () => replay().trigger();
  const claim = (moment: number) => replay().claim(moment);
  const refuse = (moment: number) => replay().refuse(moment);
  const failAfterNext = (moment: number) => replay().failAfterNext(moment);

  return {
    "schedule-is-triggered": trigger,
    "schedule-tick-is-claimed": claim,
    "schedule-tick-is-refused": refuse,
    "schedule-tick-fails-and-waits": failAfterNext,
  };
}
