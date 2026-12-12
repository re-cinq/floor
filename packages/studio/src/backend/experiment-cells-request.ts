import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cellsOf } from "@re-cinq/floor-pipeline";
import { cellResultSchema, type CellResult, type Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler } from "./requests.js";

export type ExperimentCellsRequest = Extract<Request, { type: "experiment.cells" }>;

/** The results of the experiment's cells stored under the current version of its station. */
export const experimentCellsHandler: Handler<ExperimentCellsRequest> = {
  type: "experiment.cells",
  handle: async (context, { experiment_id: id }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);
    const files = cellsOf(experiment).map((cell) => join(cellFolderOf(context.collectionDir, id, version, cell), "cell.json"));

    return files.filter((file) => existsSync(file)).flatMap(storedCellOf);
  },
};

/** The cell result the file holds, or nothing when it is not one. */
export function storedCellOf(file: string): CellResult[] {
  try {
    const parsed = cellResultSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

    return parsed.success ? [parsed.data] : [];
  } catch {
    return [];
  }
}
