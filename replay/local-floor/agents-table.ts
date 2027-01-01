// From each rule of agents.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { AgentsReplay } from "./agents-replay.js";

export function agentsTable(backend: FloorBackend) {
  let replay: AgentsReplay | undefined;

  const close = async () => {
    await replay?.close();
    replay = undefined;
  };

  const start = async () => {
    await close();
    replay = await AgentsReplay.open(backend);
  };

  return { close, read: () => replay!.read(), table: { start, ...stepsOn(() => replay!) } };
}

function stepsOn(replay: () => AgentsReplay) {
  const failsInit = () => replay().failInit();
  const startsTool = () => replay().startTool();
  const exitsZero = () => replay().exitTool(0);
  const exitsNonzero = () => replay().exitTool(1);
  const tool = { "local-floor-init-fails": failsInit, "local-floor-tool-starts": startsTool, "local-floor-tool-exits-zero": exitsZero, "local-floor-tool-exits-nonzero": exitsNonzero };

  return { ...tool, ...endStepsOn(replay) };
}

function endStepsOn(replay: () => AgentsReplay) {
  const postsEnd = () => replay().postEnd();
  const losesEnd = () => replay().loseEnd();
  const checksEnded = () => replay().checkEnded();

  return { "local-floor-end-is-posted": postsEnd, "local-floor-end-is-lost": losesEnd, "local-floor-ended-check-fails-visit": checksEnded };
}
