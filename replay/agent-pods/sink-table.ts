// From each sink rule of sink.maude to the step of the replay that does it. Every step is one call of the code, a post to the sink; the rules differ in the body posted, which no variable of theirs names.
import type { EventName } from "./sink-events.js";
import type { ModelVisit } from "./sink-facts.js";
import { SinkReplay } from "./sink-replay.js";

export function sinkTable() {
  let replay: SinkReplay;

  const start = async (sinkEventLeft: [ModelVisit, EventName][]) => {
    const events = sinkEventLeft.map(([, event]) => event);

    replay = await SinkReplay.open(sinkEventLeft[0]![0], events);
  };

  const posting = (event: EventName) => () => replay.post(event);

  return {
    read: () => replay.read(),
    table: {
      start,
      "sink-takes-stream-line": posting("streamLine"),
      "sink-takes-result-line": posting("resultLine"),
      "sink-takes-file-event": posting("fileUploaded"),
      "sink-drops-file-event": posting("fileMissing"),
      "sink-takes-plain-line": posting("plainLine"),
      "sink-stores-oversized-result": posting("oversizedResult"),
    },
  };
}
