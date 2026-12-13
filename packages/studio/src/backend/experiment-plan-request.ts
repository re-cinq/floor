import { enforce } from "@re-cinq/floor-assembly-lines";
import { planOf, writePlan } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { pricesOf } from "./agent-prices.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment, problemsOf } from "./experiment-problems.js";
import { earlierCellsOf } from "./experiments/earlier-cells.js";
import type { Handler } from "./requests.js";

export type ExperimentPlanRequest = Extract<Request, { type: "experiment.plan" }>;

/** Answers the cells and estimate of `experiments/<id>/experiment.json` and writes them to its `plan.json`. */
export const experimentPlanHandler: Handler<ExperimentPlanRequest> = {
  type: "experiment.plan",
  handle: async (context, { experiment_id: id }) => {
    const { collectionDir } = context;
    const experiment = { ...parsedExperiment(readStoredExperiment(collectionDir, id)), id };

    const problems = await problemsOf(context, experiment);

    enforce(problems.length === 0, problems.join("; "));
    const { agents } = await context.readCollection();
    const priced = new Set(agents.flatMap(pricesOf).map(([model]) => model));

    writePlan(collectionDir, experiment, priced);

    return planOf(experiment, priced, earlierCellsOf(collectionDir));
  },
};
