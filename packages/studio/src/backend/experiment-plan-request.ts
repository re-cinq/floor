import { enforce } from "@re-cinq/floor-assembly-lines";
import { planOf, writePlan } from "@re-cinq/floor-pipeline";
import type { CollectionView } from "../view.js";
import type { Request } from "../protocol.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment, problemsOf } from "./experiment-problems.js";
import type { Handler } from "./requests.js";

export type ExperimentPlanRequest = Extract<Request, { type: "experiment.plan" }>;

/** The models some agent of the collection gives a price. */
function pricedModelsOf({ agents }: CollectionView): Set<string> {
  return new Set(agents.flatMap(({ settings }) => Object.keys((settings.prices as Record<string, unknown> | undefined) ?? {})));
}

/** Answers the cells and estimate of `experiments/<id>/experiment.json` and writes them to its `plan.json`. */
export const experimentPlanHandler: Handler<ExperimentPlanRequest> = {
  type: "experiment.plan",
  handle: async (context, { experiment_id: id }) => {
    const { collectionDir } = context;
    const experiment = { ...parsedExperiment(readStoredExperiment(collectionDir, id)), id };

    const problems = await problemsOf(context, experiment);

    enforce(problems.length === 0, problems.join("; "));
    const priced = pricedModelsOf(await context.readCollection());

    writePlan(collectionDir, experiment, priced);

    return planOf(experiment, priced);
  },
};
