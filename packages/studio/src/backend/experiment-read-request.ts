import { readFileSync } from "node:fs";
import type { Request } from "../protocol.js";
import { existingExperimentFileOf } from "./experiment-file.js";
import type { Handler } from "./requests.js";

export type ExperimentReadRequest = Extract<Request, { type: "experiment.read" }>;

/** Answers the `experiment.json` of `experiments/<id>/` as parsed json; an id with no such file is refused. */
export const experimentReadHandler: Handler<ExperimentReadRequest> = {
  type: "experiment.read",
  handle: async ({ collectionDir }, { experiment_id: id }) => {
    const file = existingExperimentFileOf(collectionDir, id);

    return { experiment: JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown> };
  },
};
