// Follows again, after a restart, the runs an earlier studio on this collection followed.
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { floorClientOf } from "./floor-client.js";
import { followStartedRun } from "./floor-test-start.js";
import { rememberedRuns, type RememberedRun } from "./followed-run-memory.js";
import { readTestLine } from "./read-test-line.js";
import type { StudioContext } from "./requests.js";

type FloorConnection = NonNullable<StudioContext["floorConnection"]>;

/** Follows again each remembered run the floor still has; one that cannot be is reported and left. */
export async function followRememberedRuns(context: StudioContext, floor: FloorConnection): Promise<void> {
  const remembered = await rememberedRuns(context.collectionDir);

  await Promise.all(remembered.map(({ runId, folder, run }) => followAgain(context, floor, { runId, folder, run }).catch((cause: Error) => context.warn(`run ${runId} is not followed again: ${cause.message}`))));
}

async function followAgain(context: StudioContext, floor: FloorConnection, { runId, folder, run }: { runId: string; folder: string; run: RememberedRun | null }): Promise<void> {
  enforce(run, `${join(folder, "studio-run.json")} is not a run Studio wrote`);
  const { permission, gitAndGh, checkouts, replaying } = run;
  const line = await readTestLine(context.collectionDir, run.lineId);

  const found = await floorClientOf(floor).runs.get(runId);

  enforce(found, `the floor has no run ${runId}`);

  return followStartedRun(context, floor, { runId, startedAt: found.run.createdAt, line, folder, permission, gitAndGh, checkouts, replaying });
}
