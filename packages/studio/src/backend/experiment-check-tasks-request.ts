import { join } from "node:path";
import { type Experiment } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { experimentsDirOf, readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { baselineOf } from "./experiments/baseline.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import type { Handler } from "./requests.js";

export type ExperimentCheckTasksRequest = Extract<Request, { type: "experiment.check_tasks" }>;

/** Answers, for each task with acceptance files, whether they are red at its start. A task is checked once: the stored result is reused while its inputs are the same. */
export const experimentCheckTasksHandler: Handler<ExperimentCheckTasksRequest> = {
  type: "experiment.check_tasks",
  handle: async (context, { experiment_id: id }) => {
    const experiment: Experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    const { repo, acceptance_command: command = "" } = experiment.subject;
    const root = cellsRootOf(context.collectionDir);
    const env = { ...process.env, ...context.runEnv };
    const checked = [];

    for (const task of experiment.tasks) {
      const { reference_sha: referenceSha, acceptance: files = [] } = task;

      if (referenceSha === undefined || files.length === 0) continue;
      const { red, tail } = await baselineOf({
        root,
        experiment: id,
        task: task.id,
        startSha: task.start_sha,
        repo,
        setup: experiment.subject.setup,
        env,
        referenceSha,
        files,
        command,
        baselineFile: join(experimentsDirOf(context.collectionDir), id, "baseline", `${task.id}.json`),
      });

      checked.push({ task: task.id, red, tail });
    }

    return checked;
  },
};
