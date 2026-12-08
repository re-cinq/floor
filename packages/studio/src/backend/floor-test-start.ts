// Starts a test run on the embedded floor: its run folder and picks, and the watch that pushes the run's state to the pages.
import { runFolderName } from "../test-run/folder-names.js";
import type { Permission } from "../protocol.js";
import { startingFloorRunState } from "../test-run/floor-run-state.js";
import type { TestLine } from "../test-run/test-line.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import { startFloorRun } from "./floor-run-start.js";
import { watchFloorRun } from "./floor-run-watch.js";
import { readTestLine } from "./read-test-line.js";
import type { FollowedFloorRun, StudioContext } from "./requests.js";
import { createRunFolder, removeRunFolder } from "./test-run-folder.js";

type FloorConnection = NonNullable<StudioContext["floorConnection"]>;

export interface FloorTestStart {
  line: string;
  workspace: string;
  entered: Record<string, string>;
  permission: Permission;
}

export async function startFloorTestRun(context: StudioContext, floor: FloorConnection, { line, workspace, entered, permission }: FloorTestStart): Promise<{ run: string; folder: string }> {
  const testLine = await readTestLine(context.collectionDir, line);
  const folder = await createRunFolder(workspace, runFolderName(line, new Date()));
  const { run, checkouts } = await startFloorRun(floor, { collectionDir: context.collectionDir, lineId: line, entered, hostKeys: context.hostKeys }).catch(removingFolder(folder));

  context.picks.set(run.id, { root: folder, permission, gitAndGh: false, checkoutOf: (url) => checkouts[url] });
  followFloorRun(context, floor, { runId: run.id, line: testLine, folder });

  return { run: run.id, folder };
}

function removingFolder(folder: string): (cause: Error) => Promise<never> {
  return async (cause) => {
    await removeRunFolder(folder);
    throw cause;
  };
}

function followFloorRun(context: StudioContext, floor: FloorConnection, { runId, line, folder }: { runId: string; line: TestLine; folder: string }): void {
  // The watch tells a state only after its first awaited frame, so `followed` exists by then.
  const onState = (state: TestRunState): void => {
    followed.state = state;
    context.broadcast({ type: "test.changed", run: runId, state });
  };

  const { stop } = watchFloorRun(floor, { runId, line, folder }, { onState, onProblem: ignoreProblem });
  const followed: FollowedFloorRun = { floor, stop, state: startingFloorRunState({ line, folder }) };

  context.floorRuns.set(runId, followed);
}

/** No frame carries a problem of one run yet, so a problem while following a run is not shown. */
function ignoreProblem(): void {}
