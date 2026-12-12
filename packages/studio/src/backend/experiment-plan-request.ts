import { enforce } from "@re-cinq/floor-assembly-lines";
import { experimentSchema, planOf, writePlan } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { readStoredExperiment } from "./experiment-file.js";
import { problemsOf } from "./experiment-validate-request.js";
import type { Handler } from "./requests.js";

export type ExperimentPlanRequest = Extract<Request, { type: "experiment.plan" }>;

/** Answers the cells and estimate of `experiments/<id>/experiment.json` and writes them to its `plan.json`. */
export const experimentPlanHandler: Handler<ExperimentPlanRequest> = {
  type: "experiment.plan",
  handle: async (context, { experiment_id: id }) => {
    const { collectionDir } = context;
    const experiment = { ...experimentSchema.parse(readStoredExperiment(collectionDir, id)), id };

    const problems = await problemsOf(context, experiment);

    enforce(problems.length === 0, problems.join("; "));
    writePlan(collectionDir, experiment);

    return planOf(experiment);
  },
};
