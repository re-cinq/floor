// The rules of lines.maude are the dispatcher's handling of the claimed event and the calls a worker makes on it late.
import type { FloorBackend } from "../floor.js";
import { LinesReplay } from "./lines-replay.js";

export function linesTable(backend: FloorBackend) {
  let replay: LinesReplay;

  const start = async (lateCallOnSettledLeft: boolean[]) => {
    replay = await LinesReplay.open(backend, lateCallOnSettledLeft);
  };

  const eventsOneLineRefusesBesideAnother = () => replay.handle();
  const eventsLateCallChangesNothing = () => replay.callLate();

  return {
    read: () => replay.facts(),
    table: { start, "events-one-line-refuses-beside-another": eventsOneLineRefusesBesideAnother, "events-late-call-changes-nothing": eventsLateCallChangesNothing },
  };
}
