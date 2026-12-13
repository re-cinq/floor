import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { cellsOf, type Experiment } from "@re-cinq/floor-pipeline";
import { cellResultSchema, type CellResult, type Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { experimentsDirOf, readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { refreshSummary } from "./experiment-results-request.js";
import { cellCheckoutFolderOf, cellRunFolderOf } from "./experiments/cell-checkout.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { isJudged, judgeCellOf, storedJudgeOf } from "./experiments/judge-cell.js";
import { stationVersionOf } from "./experiments/station-version.js";
import { nodeOf } from "./fixture-requests.js";
import type { Handler, StudioContext } from "./requests.js";

export type ExperimentJudgeCellRequest = Extract<Request, { type: "experiment.judge_cell" }>;

/** Judges the cell again, for one whose judge gave an `error`. It answers at once; the cell is pushed with its new judge when the judge is done. */
export const experimentJudgeCellHandler: Handler<ExperimentJudgeCellRequest> = {
  type: "experiment.judge_cell",
  handle: async (context, { experiment_id: id, task, arm, replicate }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    const name = `${task}/${arm}/rep-${replicate}`;

    enforce(cellsOf(experiment).some((cell) => cell.task === task && cell.arm === arm && cell.replicate === replicate), `${name} is not a cell of ${id}`);
    enforce(experiment.judge !== undefined, `${id} has no judge`);
    const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);
    const folder = cellFolderOf(context.collectionDir, id, version, { task, arm, replicate });
    const cell = cellResultSchema.parse(JSON.parse(readFileSync(join(folder, "cell.json"), "utf8")));

    enforce(cell.state === "done", `${name} did not finish, so there is nothing to judge`);
    const stored = storedJudgeOf(folder);

    enforce(stored !== undefined && "error" in stored, `${name} has no judge error to try again`);

    void judgedCellOf(context, { experiment, cell, version }).then(
      async (judged) => {
        await refreshSummary(context, id);
        context.broadcast({ type: "experiment.cell", experiment_id: id, cell: judged });
      },
      (cause: Error) => context.warn(`the judge of ${name} failed: ${cause.message}`),
    );

    return { judged: name };
  },
};

/** The cell with the judge's grade; the judge's files are written beside `cell.json`. */
export async function judgedCellOf(context: StudioContext, { experiment, cell, version }: { experiment: Experiment; cell: CellResult; version: string }): Promise<CellResult> {
  const resultFolder = cellFolderOf(context.collectionDir, experiment.id, version, cell);
  const checkout = cellCheckoutFolderOf({ root: cellsRootOf(context.collectionDir), experiment: experiment.id, version, task: cell.task, arm: cell.arm, replicate: cell.replicate });
  const node = nodeOf(await context.readCollection(), experiment.line, experiment.station);
  const judge = await judgeCellOf({ experiment, cell, node, resultFolder, runFolder: cellRunFolderOf(checkout), experimentFolder: join(experimentsDirOf(context.collectionDir), experiment.id), env: { ...process.env, ...context.runEnv }, ...(context.stopping === undefined ? {} : { stopping: context.stopping }) });

  return judge === undefined ? cell : { ...cell, judge };
}

/** The results folders this Studio has queued for a judge, so each is judged once until Studio restarts. */
const judging = new Set<string>();
let judgeQueue: Promise<unknown> = Promise.resolve();

/** Judges in the background, one cell after another, a done cell whose judge never ran, as when Studio stopped first, and hands it over with its judge. */
export function judgeLater(context: StudioContext, judged: { experiment: Experiment; cell: CellResult; version: string }, onJudged: (cell: CellResult) => void): void {
  const folder = cellFolderOf(context.collectionDir, judged.experiment.id, judged.version, judged.cell);

  if (!isJudged(judged) || judging.has(folder) || existsSync(join(folder, "judge.json"))) return;
  judging.add(folder);
  judgeQueue = judgeQueue.then(() => judgedCellOf(context, judged)).then(onJudged, (cause: Error) => context.warn(`the judge of ${folder} failed: ${cause.message}`));
}
