import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { cellsOf, type Experiment } from "@re-cinq/floor-pipeline";
import { cellResultSchema, type CellResult, type ExperimentResults, type Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { experimentsDirOf, readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { scoredCellOf } from "./experiments/score-cell.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler, StudioContext } from "./requests.js";

export type ExperimentResultsRequest = Extract<Request, { type: "experiment.results" }>;

/** The cells of one version of the experiment's station, with the versions that have cells and the version of the station now. */
export const experimentResultsHandler: Handler<ExperimentResultsRequest> = {
  type: "experiment.results",
  handle: async (context, { experiment_id: id, version }) => {
    const { current, shown, versions, cells } = await experimentResultsOf(context, id, version);

    return { current, shown, versions, cells };
  },
};

/** The results of experiment `id`, of `version` when given. */
export async function experimentResultsOf(context: StudioContext, id: string, version?: string): Promise<ExperimentResults & { station: string }> {
  const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
  const stored = storedOf(context.collectionDir, experiment);
  const versions = versionsOf(stored);
  const current = currentVersionOf(await context.readCollection(), experiment);

  enforce(version === undefined || versions.some((each) => each.version === version), `${id} has no results for version ${version}`);
  const shown = version ?? shownOf(current, versions);

  const found = stored.find((each) => each.version === shown)?.found ?? [];
  const scoring = { experiment, root: cellsRootOf(context.collectionDir), experimentFolder: join(experimentsDirOf(context.collectionDir), id), version: shown, env: { ...process.env, ...context.runEnv } };
  const cells = await Promise.all(found.map((cell) => scoredCellOf(cell, { ...scoring, resultFolder: cellFolderOf(context.collectionDir, id, shown, cell) })));

  return { current, shown, versions, cells, station: experiment.station };
}

type StoredVersion = { version: string; found: CellResult[] };

/** Each version folder under `cells/` with the cells of the plan it holds, in plan order. */
function storedOf(collectionDir: string, experiment: Experiment): StoredVersion[] {
  const cells = cellsOf(experiment);

  return storedVersionsOf(collectionDir, experiment.id).map((version) => ({
    version,
    found: cells.flatMap((cell) => storedCellOf(join(cellFolderOf(collectionDir, experiment.id, version, cell), "cell.json"))),
  }));
}

/** The versions that have cells, newest first by their latest `started_at`. */
function versionsOf(stored: StoredVersion[]): ExperimentResults["versions"] {
  return stored
    .filter(({ found }) => found.length > 0)
    .map(({ version, found }) => ({ version, cells: found.length, latest_at: latestOf(found) }))
    .sort((first, second) => second.latest_at.localeCompare(first.latest_at));
}

/** The version now when it has cells, otherwise the newest version, otherwise the version now. */
function shownOf(current: string, versions: ExperimentResults["versions"]): string {
  return versions.some((each) => each.version === current) ? current : (versions[0]?.version ?? current);
}

function storedVersionsOf(collectionDir: string, id: string): string[] {
  const folder = join(collectionDir, "experiments", id, "cells");

  return existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : [];
}

function latestOf(found: CellResult[]): string {
  return found.map((cell) => cell.started_at).sort().at(-1) ?? "";
}

function currentVersionOf(collection: Parameters<typeof stationVersionOf>[0], { line, station }: { line: string; station: string }): string {
  try {
    return stationVersionOf(collection, line, station);
  } catch {
    return "";
  }
}

/** The cell result the file holds, or nothing when it is missing or not one. */
function storedCellOf(file: string): CellResult[] {
  try {
    const parsed = cellResultSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

    return parsed.success ? [parsed.data] : [];
  } catch {
    return [];
  }
}
