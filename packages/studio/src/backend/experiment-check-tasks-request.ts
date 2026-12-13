import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment, problemsOf } from "./experiment-problems.js";
import { baselineOf } from "./experiments/baseline.js";
import { baselineInputOf, experimentPlaceOf } from "./experiments/experiment-place.js";
import type { Handler } from "./requests.js";

export type ExperimentCheckTasksRequest = Extract<Request, { type: "experiment.check_tasks" }>;

/** Answers, for each task with acceptance files, whether they are red at its start. The tasks run one after the other, and a stored result is reused while its inputs are the same. Refused while the experiment has a problem, as a plan is. */
export const experimentCheckTasksHandler: Handler<ExperimentCheckTasksRequest> = {
  type: "experiment.check_tasks",
  handle: async (context, { experiment_id: id }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    const problems = await problemsOf(context, experiment);

    enforce(problems.length === 0, problems.join("; "));
    const place = experimentPlaceOf(context, experiment);
    const checked = [];

    for (const task of experiment.tasks) {
      const input = baselineInputOf(place, task);

      if (input === undefined) continue;
      const { red, tail } = await baselineOf(input);

      checked.push({ task: task.id, red, tail });
    }

    return checked;
  },
};
