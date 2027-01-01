// From each rule of listed.maude to the step of the replay that does it: the text of the agent's result is the one the rule's agentResult says.
import type { FloorBackend } from "../blobs/floor.js";
import { WalkedRun, type ModelVisit } from "../walked-run.js";
import { resultText } from "./listed-facts.js";
import { ListedReplay } from "./listed-replay.js";

export function listedTable(backend: FloorBackend) {
  let replay: ListedReplay;

  const start = async (visit: [ModelVisit, string][], listsChangesRequested: string[], resultRequired: string[]) => {
    replay = await ListedReplay.open(backend, { visit: visit[0]![0], listed: listsChangesRequested.length > 0, required: resultRequired.length > 0 });
  };

  return {
    read: () => replay.read(),
    close: async () => {
      await WalkedRun.stopLoop();
      await backend.close();
    },
    table: { start, ...agentSteps(() => replay), ...personSteps(() => replay) },
  };
}

function agentSteps(replay: () => ListedReplay) {
  const ends = (text: string) => () => replay().agentEnds(text);
  // The late report of a cancelled run is the same call as an agent that ends with the success marker.
  const succeeds = ends(resultText("succeeded", "absent"));
  const failsByNodeResult = ends(resultText("failed", "succeeded"));

  return {
    "dispatch-agent-marks-changes-requested": ends(resultText("changesRequested", "absent")),
    "dispatch-agent-requests-changes": ends(resultText("absent", "changesRequested")),
    "dispatch-agent-approves-last": ends(resultText("absent", "succeeded", ["changesRequested"])),
    "dispatch-agent-ends-with-node-result": failsByNodeResult,
    "dispatch-agent-ends-with-review-result": ends(resultText("absent", "succeeded")),
    "dispatch-agent-ends-with-no-marker": ends(resultText("absent", "absent")),
    "dispatch-agent-ends-with-unreadable-marker": ends(resultText("unreadable", "succeeded")),
    "dispatch-agent-ends-with-success-marker": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "report-fails-on-settled-run": failsByNodeResult,
  };
}

function personSteps(replay: () => ListedReplay) {
  const cancelsRun = () => replay().cancelRun();

  return { "person-cancels-run": cancelsRun };
}
