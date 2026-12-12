import { readFileSync } from "node:fs";
import { experimentSchema, planOf, writePlan } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { existingExperimentFileOf } from "./experiment-file.js";
import type { Handler } from "./requests.js";

export type ExperimentPlanRequest = Extract<Request, { type: "experiment.plan" }>;

/** Answers the cells and estimate of `experiments/<id>/experiment.json` and writes them to its `plan.json`. */
export const experimentPlanHandler: Handler<ExperimentPlanRequest> = {
  type: "experiment.plan",
  handle: async ({ collectionDir }, { experiment_id: id }) => {
    const experiment = experimentSchema.parse(JSON.parse(readFileSync(existingExperimentFileOf(collectionDir, id), "utf8")));

    writePlan(collectionDir, experiment);

    return planOf(experiment);
  },
};
