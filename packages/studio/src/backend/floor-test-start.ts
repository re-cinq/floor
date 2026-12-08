// Starts a test run on the embedded floor: its run folder and picks, and the watch that pushes the run's state to the pages.
import { rm } from "node:fs/promises";
import { runFolderName } from "../test-run/folder-names.js";
import type { Permission } from "../protocol.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import { startFloorRun } from "./floor-run-start.js";
import { watchFloorRun } from "./floor-run-watch.js";
import { readTestLine } from "./read-test-line.js";
import type { FollowedFloorRun, StudioContext } from "./requests.js";
import { createRunFolder } from "./test-run-folder.js";

type FloorConnection = NonNullable<StudioContext["floorConnection"]>;

export interface FloorTestStart {
  line: string;
  workspace: string;
  entered: Record<string, string>;
  permission: Permission;
}

export async function startFloorTestRun(context: StudioContext, floor: FloorConnection, { line, workspace, entered, permission }: FloorTestStart): Promise<{ run: string; folder: string }> {
  const folder = await createRunFolder(workspace, runFolderName(line, new Date()));
  const { run, checkouts } = await startFloorRun(floor, { collectionDir: context.collectionDir, lineId: line, entered, hostKeys: context.hostKeys }).catch(removing(folder));

  context.picks.set(run.id, { root: folder, permission, gitAndGh: false, checkoutOf: (url) => checkouts[url] });
  await followFloorRun(context, floor, { runId: run.id, lineId: line, folder });

  return { run: run.id, folder };
}

function removing(folder: string): (cause: Error) => Promise<never> {
  return async (cause) => {
    await rm(folder, { recursive: true, force: true });
    throw cause;
  };
}

async function followFloorRun(context: StudioContext, floor: FloorConnection, { runId, lineId, folder }: { runId: string; lineId: string; folder: string }): Promise<void> {
  const testLine = await readTestLine(context.collectionDir, lineId);

  if (context.floorRuns.has(runId)) return;

  const followed: FollowedFloorRun = { stop: () => undefined };

  const onState = (state: TestRunState): void => {
    followed.state = state;
    context.broadcast({ type: "test.changed", run: runId, state });
  };

  followed.stop = watchFloorRun(floor, { runId, line: testLine, folder }, { onState, onProblem: () => undefined }).stop;
  context.floorRuns.set(runId, followed);
}
