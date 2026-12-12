import { cellsOf } from "@re-cinq/floor-pipeline";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler } from "./requests.js";

export type ExperimentDiffRequest = Extract<Request, { type: "experiment.diff" }>;

/** The patch the agent left in one cell of the current station version; empty when the cell has not finished. */
export const experimentDiffHandler: Handler<ExperimentDiffRequest> = {
  type: "experiment.diff",
  handle: async (context, { experiment_id: id, task, arm, replicate }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    enforce(cellsOf(experiment).some((cell) => cell.task === task && cell.arm === arm && cell.replicate === replicate), `${task}/${arm}/rep-${replicate} is not a cell of ${id}`);
    const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);
    const file = join(cellFolderOf(context.collectionDir, id, version, { task, arm, replicate }), "diff.patch");

    return { patch: existsSync(file) ? readFileSync(file, "utf8") : "" };
  },
};
