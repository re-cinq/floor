// What the floor holds of the runs on the one git subject, said as the facts of the model.
import type { Run } from "../../packages/store/src/types.js";
import type { ReplayedFloor } from "../blobs/floor.js";

export const LOWERED = "github.com/re-cinq/otto";
export const SPELLED = "github.com/Re-Cinq/Otto";

/** The line of the replay stands for the sample line of the model. */
export const LINE_ID = "sample";

const PAGE = { limit: 10 };

const stateOf = ({ outcome }: Run) => (outcome === null ? "open" : { settled: outcome });

const subjectOf = ({ subjectKey }: Run) => (subjectKey === `target:${LOWERED}@main` ? "one" : { respelled: "one" });

export async function runsOf(floor: ReplayedFloor): Promise<Run[]> {
  const { runs } = floor.deps;
  const listed = await runs.list({}, PAGE);

  return listed.items;
}

export async function factsOf(floor: ReplayedFloor, names: Map<string, string>, idle: string[]) {
  const runs = await runsOf(floor);
  const named = runs.map((run) => ({ name: names.get(run.id) ?? "unexpected", run }));

  return {
    run: named.map(({ name, run }) => [name, run.lineId, stateOf(run)]),
    runAbout: named.map(({ name, run }) => [name, subjectOf(run)]),
    idleRun: idle.filter((name) => !named.some((held) => held.name === name)),
  };
}
