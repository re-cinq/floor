// The rules of subjectless.maude are three ways the dispatcher handles the one start event.
import type { FloorBackend } from "../floor.js";
import { SubjectlessReplay } from "./subjectless-replay.js";

export function subjectlessTable(backend: FloorBackend) {
  let replay: SubjectlessReplay;

  const start = async (idleRun: string[]) => {
    replay = await SubjectlessReplay.open(backend, idleRun);
  };

  return { read: () => replay.facts(), table: { start, ...stepsOn(() => replay) } };
}

function stepsOn(replay: () => SubjectlessReplay) {
  const eventsSubjectlessStartLosesAck = (run: string) => replay().loseAck(run);
  const eventsStartOfSeveralLinesFailsOnOne = (run: string) => replay().failBesideAnotherLine(run);
  const eventsUnackedStartBeginsSecondRun = (run: string) => replay().deliverAgain(run);

  return {
    "events-subjectless-start-loses-ack": eventsSubjectlessStartLosesAck,
    "events-start-of-several-lines-fails-on-one": eventsStartOfSeveralLinesFailsOnOne,
    "events-unacked-start-begins-second-run": eventsUnackedStartBeginsSecondRun,
  };
}
