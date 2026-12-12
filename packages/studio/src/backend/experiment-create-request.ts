import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { EXPERIMENT_GITIGNORE } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { enforceExperimentId, experimentFileOf, experimentsDirOf, writeExperimentFile } from "./experiment-file.js";
import type { Handler } from "./requests.js";

export type ExperimentCreateRequest = Extract<Request, { type: "experiment.create" }>;

/** Creates `experiments/<id>/` with its `experiment.json` and `.gitignore`; an id already used is refused and nothing is overwritten. */
export const experimentCreateHandler: Handler<ExperimentCreateRequest> = {
  type: "experiment.create",
  handle: async ({ collectionDir }, { experiment_id: id, experiment }) => {
    enforceExperimentId(id);
    mkdirSync(experimentsDirOf(collectionDir), { recursive: true });

    enforce(createdFolder(join(experimentsDirOf(collectionDir), id)), `experiment "${id}" already exists`);

    writeExperimentFile(experimentFileOf(collectionDir, id), id, experiment);
    writeFileSync(join(experimentsDirOf(collectionDir), id, ".gitignore"), EXPERIMENT_GITIGNORE);

    return { created: id };
  },
};

function createdFolder(folder: string): boolean {
  try {
    mkdirSync(folder);

    return true;
  } catch {
    return false;
  }
}
