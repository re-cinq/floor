import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { EXPERIMENT_GITIGNORE } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { experimentFileOf } from "./experiment-file.js";
import type { Handler } from "./requests.js";

export type ExperimentCreateRequest = Extract<Request, { type: "experiment.create" }>;

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Creates `experiments/<id>/` with its `experiment.json` and `.gitignore`; an id already used is refused and nothing is overwritten. */
export const experimentCreateHandler: Handler<ExperimentCreateRequest> = {
  type: "experiment.create",
  handle: async ({ collectionDir }, { experiment_id: id, experiment }) => {
    enforce(SAFE_ID.test(id), `experiment id "${id}" must be letters, digits, dots, dashes and underscores`);
    mkdirSync(join(collectionDir, "experiments"), { recursive: true });

    enforce(createdFolder(join(collectionDir, "experiments", id)), `experiment "${id}" already exists`);

    writeFileSync(experimentFileOf(collectionDir, id), `${JSON.stringify({ ...experiment, id }, null, 2)}\n`);
    writeFileSync(join(collectionDir, "experiments", id, ".gitignore"), EXPERIMENT_GITIGNORE);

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
