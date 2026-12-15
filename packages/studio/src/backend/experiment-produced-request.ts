import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cellResultSchema, type Request } from "../protocol.js";
import { cellPlaceOf } from "./experiment-cell-file.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { cellCheckoutFolderOf, cellRunFolderOf } from "./experiments/cell-checkout.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { producedFilesOf, producesOf } from "./experiments/cell-produced.js";
import type { Handler } from "./requests.js";

export type ExperimentProducedRequest = Extract<Request, { type: "experiment.produced" }>;

/** The files the station of one finished cell produced, from the cell's run folder; none when the cell has not finished. */
export const experimentProducedHandler: Handler<ExperimentProducedRequest> = {
  type: "experiment.produced",
  handle: async (context, request) => {
    const { experiment, version } = await cellPlaceOf(context, request);
    const { task, arm, replicate } = request;
    const cellFile = join(cellFolderOf(context.collectionDir, experiment.id, version, { task, arm, replicate }), "cell.json");

    if (!existsSync(cellFile)) return { files: [] };
    const produces = producesOf(await context.readCollection(), experiment.line, experiment.station);
    const runFolder = cellRunFolderOf(cellCheckoutFolderOf({ root: cellsRootOf(context.collectionDir), experiment: experiment.id, version, task, arm, replicate }));

    return { files: producedFilesOf({ produces, cell: cellResultSchema.parse(JSON.parse(readFileSync(cellFile, "utf8"))), runFolder }) };
  },
};
