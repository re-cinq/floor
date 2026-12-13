import { join, relative, sep } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { ExperimentListing, Request } from "../protocol.js";
import { experimentFileOf, experimentsDirOf } from "./experiment-file.js";
import { experimentResultsOf, storedCellOf } from "./experiment-results-request.js";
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

/** The station, when the newest cell started, the arm ranked first and whether the newest results are of the station now; a line that left the pack has no state. */
async function stateOf(context: StudioContext, id: string): Promise<Omit<ExperimentListing, "id" | "line">> {
  try {
    const { experiment: { station }, current } = await experimentResultsOf(context, id);
    const newest = newestCellOf(context.collectionDir, id);
    const best = bestArmOf(context.collectionDir, id, current);

    if (newest === undefined) return { station, ...best };

    return { station, latest_at: newest.startedAt, ...(current === "" ? {} : { state: newest.version === current ? "current" : "older" }), ...best };
  } catch {
    return {};
  }
}

/** The version and `started_at` of the newest `cell.json` under `cells/`, whatever arm or task it belongs to; nothing with no cell. */
function newestCellOf(collectionDir: string, id: string): { version: string; startedAt: string } | undefined {
  const cells = join(experimentsDirOf(collectionDir), id, "cells");
  const found = existsSync(cells) ? readdirSync(cells, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && entry.name === "cell.json") : [];
  const started = found.flatMap((entry) => storedCellOf(join(entry.parentPath, entry.name)).map(({ started_at: startedAt }) => ({ startedAt, version: relative(cells, entry.parentPath).split(sep)[0] })));

  return started.sort((first, second) => second.startedAt.localeCompare(first.startedAt))[0];
}

/** The arm ranked 1 in the `summary.json` of the version now; nothing when the file is missing, unreadable or of another version. */
// eslint-disable-next-line @typescript-eslint/naming-convention -- the wire spells this key in snake_case
function bestArmOf(collectionDir: string, id: string, current: string): { best_arm?: string } {
  try {
    const { version, arms } = JSON.parse(readFileSync(join(experimentsDirOf(collectionDir), id, "summary.json"), "utf8")) as { version?: unknown; arms?: { arm?: unknown; rank?: unknown }[] };
    const best = arms?.find(({ rank }) => rank === 1)?.arm;

    return version === current && typeof best === "string" ? { best_arm: best } : {};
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
