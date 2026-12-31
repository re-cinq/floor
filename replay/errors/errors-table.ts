// From the rule of errors.maude to the step of the replay that does it.
import type { FloorBackend } from "../blobs/floor.js";
import { ErrorsReplay, type Place } from "./errors-replay.js";

export function errorsTable(backend: FloorBackend) {
  let replay: ErrorsReplay;

  const start = async (errorsAskLeft: Place[]) => {
    replay = await ErrorsReplay.open(backend, errorsAskLeft);
  };

  const nameBadId = (place: Place) => replay.ask(place);

  return {
    read: () => replay.facts(),
    table: { start, "errors-caller-names-bad-id": nameBadId },
  };
}
