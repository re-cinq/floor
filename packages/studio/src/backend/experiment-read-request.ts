import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import type { Handler } from "./requests.js";

export type ExperimentReadRequest = Extract<Request, { type: "experiment.read" }>;

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Answers the `experiment.json` of `experiments/<id>/` as parsed json; an id with no such file is refused. */
export const experimentReadHandler: Handler<ExperimentReadRequest> = {
  type: "experiment.read",
  handle: async ({ collectionDir }, { experiment_id: id }) => {
    const file = join(collectionDir, "experiments", id, "experiment.json");

    enforce(SAFE_ID.test(id), `experiment id "${id}" must be letters, digits, dots, dashes and underscores`);

    enforce(existsSync(file), `experiment "${id}" does not exist`);

    return { experiment: JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown> };
  },
};
