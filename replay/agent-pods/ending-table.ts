// From each rule of the two ending worlds to the step of the replay that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../floor.js";
import { EndingReplay, type Conversation, type ModelVisit } from "./ending-replay.js";

export function endingTable(backend: FloorBackend) {
  let replay: EndingReplay;

  const open = async (visit: [ModelVisit, string][], conversation: Conversation) => {
    replay = await EndingReplay.open(backend, visit[0]![0], conversation);
  };

  const startContinuing = (visit: [ModelVisit, string][]) => open(visit, "continue");

  const startErred = async (visit: [ModelVisit, string][]) => {
    await open(visit, "new");
    await replay.resultLineErrs();
  };

  const saves = () => replay.savesConversation();
  const errs = () => replay.agentPhaseEnds();
  const phaseFails = () => replay.phaseFails();
  const ends = { "sink-phase-fails": phaseFails };

  return {
    read: () => replay.read(),
    saved: { start: startContinuing, "conversation-archive-saved": saves, ...ends },
    erred: { start: startErred, "sink-agent-erred": errs, ...ends },
  };
}
