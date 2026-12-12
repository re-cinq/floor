import { cellsOf } from "@re-cinq/floor-pipeline";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Request, RunLine } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler } from "./requests.js";

export type ExperimentTranscriptRequest = Extract<Request, { type: "experiment.transcript" }>;

/** The lines the agent printed in one cell of the current station version; none when the cell has not finished. */
export const experimentTranscriptHandler: Handler<ExperimentTranscriptRequest> = {
  type: "experiment.transcript",
  handle: async (context, { experiment_id: id, task, arm, replicate }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    enforce(cellsOf(experiment).some((cell) => cell.task === task && cell.arm === arm && cell.replicate === replicate), `${task}/${arm}/rep-${replicate} is not a cell of ${id}`);
    const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);
    const file = join(cellFolderOf(context.collectionDir, id, version, { task, arm, replicate }), "transcript.jsonl");
    const lines: RunLine[] = existsSync(file)
      ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((text) => ({ stream: "stdout", text }))
      : [];

    return { lines };
  },
};
