import { experimentSchema } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { problemsOf, shapeProblemsOf } from "./experiment-problems.js";
import type { Handler } from "./requests.js";

export type ExperimentValidateRequest = Extract<Request, { type: "experiment.validate" }>;

/** Answers the ways an experiment disagrees with the open collection or its subject repository; a body that is no experiment answers what is wrong with its shape. */
export const experimentValidateHandler: Handler<ExperimentValidateRequest> = {
  type: "experiment.validate",
  handle: async (context, { experiment }) => {
    const parsed = experimentSchema.safeParse(experiment);

    if (!parsed.success) return { problems: shapeProblemsOf(parsed.error) };

    return { problems: await problemsOf(context, parsed.data) };
  },
};
