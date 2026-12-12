import type { Request } from "../protocol.js";
import { existingExperimentFileOf, writeExperimentFile } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import type { Handler } from "./requests.js";

export type ExperimentSaveRequest = Extract<Request, { type: "experiment.save" }>;

/** Rewrites an existing experiment's `experiment.json`; the folder name stays its id. */
export const experimentSaveHandler: Handler<ExperimentSaveRequest> = {
  type: "experiment.save",
  handle: async ({ collectionDir }, { experiment_id: id, experiment }) => {
    parsedExperiment({ ...experiment, id });
    writeExperimentFile(existingExperimentFileOf(collectionDir, id), id, experiment);

    return { saved: id };
  },
};
