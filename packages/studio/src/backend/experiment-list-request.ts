import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { ExperimentListing, Request } from "../protocol.js";
import { experimentFileOf, experimentsDirOf } from "./experiment-file.js";
import type { Handler, StudioContext } from "./requests.js";

export type ExperimentListRequest = Extract<Request, { type: "experiment.list" }>;

export const experimentListHandler: Handler<ExperimentListRequest> = {
  type: "experiment.list",
  handle: async (context) => experimentListings(context),
};

/** Each `experiments/<id>/` folder of the pack with the line its `experiment.json` names, by id. */
export function experimentListings({ collectionDir }: Pick<StudioContext, "collectionDir">): ExperimentListing[] {
  const root = experimentsDirOf(collectionDir);
  const ids = existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort() : [];

  return ids.map((id) => ({ id, ...lineOf(experimentFileOf(collectionDir, id)) }));
}

function lineOf(file: string): { line?: string } {
  try {
    const { line } = JSON.parse(readFileSync(file, "utf8")) as { line?: unknown };

    return typeof line === "string" ? { line } : {};
  } catch {
    return {};
  }
}
