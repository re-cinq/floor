import { join } from "node:path";
import type { Experiment } from "@re-cinq/floor-pipeline";
import { experimentsDirOf } from "../experiment-file.js";
import { homeExpanded } from "../expand-home.js";
import type { StudioContext } from "../requests.js";
import type { BaselineInput } from "./baseline.js";
import { cellsRootOf } from "./cells-root.js";

/** Where an experiment's files and checkouts live, and the environment its commands get. */
export interface ExperimentPlace {
  experiment: Experiment;
  /** Where the cell checkouts of the collection live. */
  root: string;
  /** `experiments/<id>/`. */
  folder: string;
  env: NodeJS.ProcessEnv;
  stopping?: AbortSignal;
}

export function experimentPlaceOf(context: StudioContext, experiment: Experiment): ExperimentPlace {
  return { experiment, root: cellsRootOf(context.collectionDir), folder: join(experimentsDirOf(context.collectionDir), experiment.id), env: { ...process.env, ...context.runEnv }, stopping: context.stopping };
}

/** What it takes to run a task's acceptance files at its start; nothing for a task that has none, or no commit or command to run them with. */
export function baselineInputOf({ experiment, root, folder, env, stopping }: ExperimentPlace, task: Experiment["tasks"][number]): BaselineInput | undefined {
  const { repo, setup, acceptance_command: command } = experiment.subject;
  const { reference_sha: referenceSha, acceptance: files = [] } = task;

  if (!command || !referenceSha || files.length === 0) return undefined;

  return { root, experiment: experiment.id, task: task.id, startSha: task.start_sha, repo: homeExpanded(repo), setup, env, stopping, referenceSha, files, command, baselineFile: join(folder, "baseline", `${task.id}.json`) };
}
