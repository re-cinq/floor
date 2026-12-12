import type { Request } from "../protocol.js";
import { readStoredExperiment } from "./experiment-file.js";
import type { Handler } from "./requests.js";

export type ExperimentReadRequest = Extract<Request, { type: "experiment.read" }>;

/** Answers the `experiment.json` of `experiments/<id>/` as parsed json; an id with no such file is refused. */
export const experimentReadHandler: Handler<ExperimentReadRequest> = {
  type: "experiment.read",
  handle: async ({ collectionDir }, { experiment_id: id }) => {
    return { experiment: readStoredExperiment(collectionDir, id) as Record<string, unknown> };
  },
};
