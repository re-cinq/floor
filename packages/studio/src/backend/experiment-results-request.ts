import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { cellsOf, type Experiment } from "@re-cinq/floor-pipeline";
import { cellResultSchema, type CellResult, type ExperimentResults, type Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { homeExpanded } from "./expand-home.js";
import { cellCheckoutFolderOf } from "./experiments/cell-checkout.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { scoreCell } from "./experiments/score-cell.js";
import { experimentPlaceOf } from "./experiments/experiment-place.js";
import { scoreLater, storedAcceptanceScoreOf } from "./experiments/score-acceptance.js";
import { storedChecksOf } from "./experiments/score-checks.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler, StudioContext } from "./requests.js";

export type ExperimentResultsRequest = Extract<Request, { type: "experiment.results" }>;

/** The cells of one version of the experiment's station, with the versions that have cells and the version of the station now. Reading them has the cells of the version now that Studio stopped before scoring scored, each pushed once it is. */
export const experimentResultsHandler: Handler<ExperimentResultsRequest> = {
  type: "experiment.results",
  handle: async (context, { experiment_id: id, version }) => {
    const { current, shown, versions, cells: read, experiment } = await experimentResultsOf(context, id, version);
    const cells = shown === current ? await rescoredCells(context, experiment, { version: current, cells: read }) : read;

    if (shown === current) scoreLeftOvers(context, experiment, { version: current, cells });

    return { current, shown, versions, cells };
  },
};

/** The results of experiment `id`, of `version` when given. */
export async function experimentResultsOf(context: StudioContext, id: string, version?: string): Promise<ExperimentResults & { experiment: Experiment }> {
  const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
  const stored = storedOf(context.collectionDir, experiment);
  const versions = versionsOf(stored);
  const current = currentVersionOf(await context.readCollection(), experiment);

  enforce(version === undefined || versions.some((each) => each.version === version), `${id} has no results for version ${version}`);
  const shown = version ?? shownOf(current, versions);

  const found = stored.find((each) => each.version === shown)?.found ?? [];
  const cells = found.map((cell) => ({ ...cell, ...storedAcceptanceScoreOf(cellFolderOf(context.collectionDir, id, shown, cell)), ...storedChecksOf(cellFolderOf(context.collectionDir, id, shown, cell)) }));

  return { current, shown, versions, cells, experiment };
}

/** The cells, where a done cell of a subject with checks that has no `checks.json` is scored again first, since Studio stopped before it was. */
async function rescoredCells(context: StudioContext, experiment: Experiment, { version, cells }: { version: string; cells: CellResult[] }): Promise<CellResult[]> {
  const rescored: CellResult[] = [];

  for (const cell of cells) {
    rescored.push(await rescoredCell(context, experiment, { version, cell }));
  }

  return rescored;
}

async function rescoredCell(context: StudioContext, experiment: Experiment, { version, cell }: { version: string; cell: CellResult }): Promise<CellResult> {
  const { subject } = experiment;
  const folder = cellFolderOf(context.collectionDir, experiment.id, version, cell);
  const checkout = cellCheckoutFolderOf({ root: cellsRootOf(context.collectionDir), experiment: experiment.id, version, task: cell.task, arm: cell.arm, replicate: cell.replicate });
  const task = experiment.tasks.find(({ id }) => id === cell.task);

  if (task === undefined || !lacksChecks(cell, { experiment, folder, checkout })) {
    return cell;
  }

  await scoreCell({
    checkout,
    startSha: task.start_sha,
    subjectRepo: homeExpanded(subject.repo),
    referenceSha: task.reference_sha,
    folder,
    env: { ...process.env, ...context.runEnv },
    checks: { copy: `${checkout}.checks`, list: subject.checks, ...(subject.setup === undefined ? {} : { setup: subject.setup }) },
  });

  return { ...cell, ...storedChecksOf(folder) };
}

/** Whether `cell` is a done cell of a subject with checks whose `checks.json` is missing while its checkout is still there. */
function lacksChecks(cell: CellResult, { experiment, folder, checkout }: { experiment: Experiment; folder: string; checkout: string }): boolean {
  const { checks } = experiment.subject;
  const hasChecks = checks.length > 0;
  const known = experiment.tasks.some(({ id }) => id === cell.task);

  return cell.state === "done" && hasChecks && known && !existsSync(join(folder, "checks.json")) && existsSync(checkout);
}

function scoreLeftOvers(context: StudioContext, experiment: Experiment, { version, cells }: { version: string; cells: CellResult[] }): void {
  const place = { ...experimentPlaceOf(context, experiment), version };

  for (const cell of cells) {
    const resultFolder = cellFolderOf(context.collectionDir, experiment.id, version, cell);

    scoreLater(cell, { ...place, resultFolder }, (score) => context.broadcast({ type: "experiment.cell", experiment_id: experiment.id, cell: { ...cell, ...score } }));
  }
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
export function storedCellOf(file: string): CellResult[] {
  try {
    const parsed = cellResultSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

    return parsed.success ? [parsed.data] : [];
  } catch {
    return [];
  }
}
