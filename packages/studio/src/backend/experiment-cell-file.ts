import { cellsOf } from "@re-cinq/floor-pipeline";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { join } from "node:path";
import type { StudioContext } from "./requests.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { stationVersionOf } from "./experiments/station-version.js";

interface CellAsked {
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the request spells this key in snake_case
  experiment_id: string;
  task: string;
  arm: string;
  replicate: number;
}

/** The path of a file in the folder of one cell of the current station version, refusing a cell the experiment does not have. */
export async function cellFileOf(context: StudioContext, { experiment_id: id, task, arm, replicate }: CellAsked, name: string): Promise<string> {
  const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };

  enforce(cellsOf(experiment).some((cell) => cell.task === task && cell.arm === arm && cell.replicate === replicate), `${task}/${arm}/rep-${replicate} is not a cell of ${id}`);
  const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);

  return join(cellFolderOf(context.collectionDir, id, version, { task, arm, replicate }), name);
}
