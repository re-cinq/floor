// The one rule of answering.maude is the dispatcher's handling of the claimed event.
import type { FloorBackend } from "../floor.js";
import { AnsweringReplay } from "./answering-replay.js";

export function answeringTable(backend: FloorBackend) {
  let replay: AnsweringReplay;

  const start = async () => {
    replay = await AnsweringReplay.open(backend);
  };

  const eventsAnsweringEventDies = () => replay.handle();

  return { read: () => replay.facts(), table: { start, "events-answering-event-dies": eventsAnsweringEventDies } };
}
