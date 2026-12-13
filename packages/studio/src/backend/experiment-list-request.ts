import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { ExperimentListing, Request } from "../protocol.js";
import { experimentFileOf, experimentsDirOf } from "./experiment-file.js";
import { experimentResultsOf } from "./experiment-results-request.js";
import type { Handler, StudioContext } from "./requests.js";

export type ExperimentListRequest = Extract<Request, { type: "experiment.list" }>;

export const experimentListHandler: Handler<ExperimentListRequest> = {
  type: "experiment.list",
  handle: async (context) => experimentListings(context),
};

/** Each `experiments/<id>/` folder of the pack with the line its `experiment.json` names, by id. The collection is read once for all of them; when it cannot be read, none has a state. */
export async function experimentListings(context: StudioContext): Promise<ExperimentListing[]> {
  const { collectionDir } = context;
  const root = experimentsDirOf(collectionDir);
  const ids = existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort() : [];

  const collection = ids.length === 0 ? undefined : await context.readCollection().catch(() => undefined);
  const held = collection && { ...context, readCollection: async () => collection };

  return Promise.all(ids.map(async (id) => ({ id, ...lineOf(experimentFileOf(collectionDir, id)), ...(held && (await stateOf(held, id))) })));
}

/** The station and whether its newest results are of the station now; empty when the experiment has no cells. */
async function stateOf(context: StudioContext, id: string): Promise<Pick<ExperimentListing, "station" | "state">> {
  try {
    const { experiment: { station }, current, versions } = await experimentResultsOf(context, id);

    return versions.length === 0 ? {} : { station, state: versions[0]?.version === current ? "current" : "older" };
  } catch {
    return {};
  }
}

function lineOf(file: string): { line?: string } {
  try {
    const { line } = JSON.parse(readFileSync(file, "utf8")) as { line?: unknown };

    return typeof line === "string" ? { line } : {};
  } catch {
    return {};
  }
}
