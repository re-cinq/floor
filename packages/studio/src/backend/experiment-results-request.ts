import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { cellsOf, summaryOf, type Experiment } from "@re-cinq/floor-pipeline";
import { cellResultSchema, type CellResult, type ExperimentResults, type Request, type Summary } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { isRemoteRepo, parsedExperiment } from "./experiment-problems.js";
import { cellCheckoutFolderOf } from "./experiments/cell-checkout.js";
import { scoreCellLater } from "./experiments/score-cell.js";
import { scoreClusterCellLater } from "./experiments/cluster-run.js";
import { judgeLater } from "./experiment-judge-request.js";
import { experimentPlaceOf, scoreInputOf, type ExperimentPlace } from "./experiments/experiment-place.js";
import { storedJudgeOf } from "./experiments/judge-cell.js";
import { scoreLater, storedAcceptanceScoreOf } from "./experiments/score-acceptance.js";
import { storedChecksOf } from "./experiments/score-checks.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler, StudioContext } from "./requests.js";

const COST_DECIMALS = 6;

export type ExperimentResultsRequest = Extract<Request, { type: "experiment.results" }>;

/** The cells of one version of the experiment's station, with the versions that have cells and the version of the station now. Reading them has the cells of the version now that Studio stopped before scoring scored, each pushed once it is. */
export const experimentResultsHandler: Handler<ExperimentResultsRequest> = {
  type: "experiment.results",
  handle: async (context, { experiment_id: id, version }) => {
    const { current, shown, versions, cells, experiment, judge_cost_usd: judgeCost, summary } = await experimentResultsOf(context, id, version);

    if (shown === current) {
      writeSummary(context, experiment.id, summary);
      scoreLeftOvers(context, experiment, { version: current, cells });
    }

    return { current, shown, versions, cells, judge_cost_usd: judgeCost, summary };
  },
};

/** Stores the summary of the version now beside the experiment, so the page and the next reader find it. */
function writeSummary(context: StudioContext, id: string, summary: Summary): void {
  writeFileSync(join(context.collectionDir, "experiments", id, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
}

/** Rewrites `summary.json`, then pushes the cell; a summary that cannot be written is warned of and never holds the cell back. */
export async function pushScoredCell(context: StudioContext, id: string, cell: CellResult): Promise<void> {
  await refreshSummary(context, id).catch((cause: Error) => context.warn(`the summary of ${id} was not written: ${cause.message}`));
  context.broadcast({ type: "experiment.cell", experiment_id: id, cell });
}

/** Rewrites `summary.json` when a cell of the version now finished or was scored; an older version's cell leaves it alone. */
async function refreshSummary(context: StudioContext, id: string): Promise<void> {
  const { current, shown, summary } = await experimentResultsOf(context, id);

  if (shown === current) writeSummary(context, id, summary);
}

/** The results of experiment `id`, of `version` when given. */
export async function experimentResultsOf(context: StudioContext, id: string, version?: string): Promise<ExperimentResults & { experiment: Experiment }> {
  const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
  const stored = storedOf(context.collectionDir, experiment);
  const versions = versionsOf(stored);
  const current = currentVersionOf(await context.readCollection(), experiment);

  enforce(version === undefined || versions.some((each) => each.version === version), `${id} has no results for version ${version}`);
  const shown = version ?? shownOf(current, versions);

  const found = stored.find((each) => each.version === shown)?.found ?? [];
  const cells = found.map((cell) => {
    const folder = cellFolderOf(context.collectionDir, id, shown, cell);
    const judge = storedJudgeOf(folder);

    return { ...cell, ...storedAcceptanceScoreOf(folder), ...storedChecksOf(folder), ...(judge ? { judge } : {}) };
  });
  const judgeCost = Number(cells.reduce((sum, { judge }) => sum + (judge?.cost_usd ?? 0), 0).toFixed(COST_DECIMALS));

  return { current, shown, versions, cells, experiment, judge_cost_usd: judgeCost, summary: summaryOf(experiment, cells) };
}

/** Scores in the background each done cell of the version now that Studio stopped before scoring, and pushes it once it is. */
function scoreLeftOvers(context: StudioContext, experiment: Experiment, { version, cells }: { version: string; cells: CellResult[] }): void {
  const place = { ...experimentPlaceOf(context, experiment), version };
  const push = (cell: CellResult) => void pushScoredCell(context, experiment.id, cell);

  for (const cell of cells) {
    const resultFolder = cellFolderOf(context.collectionDir, experiment.id, version, cell);

    scoreLater(cell, { ...place, resultFolder }, (score) => push({ ...cell, ...score }));
    rescoreLater(cell, { ...place, resultFolder }, () => push({ ...cell, ...storedAcceptanceScoreOf(resultFolder), ...storedChecksOf(resultFolder) }));
    judgeLater(context, { experiment, cell, version }, push);
    scoreBranchLater(context, { experiment, version, cell }, push);
  }
}

/** Fetches and scores again the branch of a cluster cell whose fetch failed, only from a repository experiment.run_cell would accept: the file may have changed since the cell ran. */
function scoreBranchLater(context: StudioContext, { experiment, version, cell }: { experiment: Experiment; version: string; cell: CellResult }, push: (cell: CellResult) => void): void {
  const task = experiment.tasks.find(({ id }) => id === cell.task);

  if (task === undefined || !isRemoteRepo(experiment.subject.repo)) return;
  scoreClusterCellLater(context, { experiment, version, task, arm: cell.arm, replicate: cell.replicate }, cell, push);
}

/** Queues the scorers again for a done cell of a local experiment (a cluster cell is scored from its branch, by `scoreClusterCellLater`) of a subject with checks whose `checks.json` is missing while its checkout is still there. */
function rescoreLater(cell: CellResult, place: ExperimentPlace & { version: string; resultFolder: string }, onScored: () => void): void {
  const { experiment, root, version, resultFolder } = place;
  const task = experiment.tasks.find(({ id }) => id === cell.task);
  const checkout = cellCheckoutFolderOf({ root, experiment: experiment.id, version, task: cell.task, arm: cell.arm, replicate: cell.replicate });

  if (task === undefined || !isLocalDoneLackingChecks(cell, { experiment, resultFolder, checkout })) return;
  scoreCellLater(scoreInputOf(place, { task, checkout, resultFolder }), onScored);
}

function isLocalDoneLackingChecks(cell: CellResult, { experiment, resultFolder, checkout }: { experiment: Experiment; resultFolder: string; checkout: string }): boolean {
  const { checks } = experiment.subject;
  const lacksChecks = checks.length > 0 && !existsSync(join(resultFolder, "checks.json")) && existsSync(checkout);

  return experiment.runs_on === "local" && cell.state === "done" && lacksChecks;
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
