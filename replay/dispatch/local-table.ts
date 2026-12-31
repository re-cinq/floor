// From each rule of local.maude to the step of the replay that does it; the model's other rules have no step.
import type { LauncherHarness } from "../../packages/agent-runner/src/local-cli-launcher.fixtures.js";
import type { FloorBackend } from "../blobs/floor.js";
import type { ModelVisit } from "./local-facts.js";
import { LocalReplay } from "./local-replay.js";

export function localTable(backend: FloorBackend, harness: LauncherHarness) {
  let replay: LocalReplay | undefined;

  const start = async (visitDispatch: [ModelVisit, string][], run: [string, string, unknown][], failedLaunches: unknown[]) => {
    const [visit, standing] = visitDispatch[0]!;

    await replay?.close();
    replay = await LocalReplay.open(backend, harness, { visit, standing, cancelled: run[0]![2] !== "open", failedBack: failedLaunches.length > 0 });
  };

  const close = async () => {
    await replay?.close();
    replay = undefined;
  };

  const tick = () => replay!.tick();
  const answer = () => replay!.answer();
  const loseFloor = () => replay!.loseFloor();
  const stop = () => replay!.stop();

  return {
    close,
    read: () => replay!.read(),
    table: {
      start,
      "dispatch-worker-claims": tick,
      "local-agents-abort": tick,
      "local-agents-launch": answer,
      "local-agents-launch-again": answer,
      "dispatch-acked-for-ended-visit": answer,
      "local-agents-lose-floor-after-launch": loseFloor,
      "local-agents-stop": stop,
    },
  };
}
