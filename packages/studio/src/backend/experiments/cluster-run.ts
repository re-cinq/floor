import { execFile } from "node:child_process";
import { renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { armKeyOf, type Experiment } from "@re-cinq/floor-pipeline";
import type { Item } from "@re-cinq/floor-contracts";
import type { CellResult } from "../../protocol.js";
import { pushScoredCell } from "../experiment-results-request.js";
import { repoRefOfUrl } from "../checkout-repo-url.js";
import { floorsOf } from "../floors-file.js";
import { startableOverlayFor } from "../floor-run-start.js";
import type { PlannedCell } from "../experiment-run-cell-request.js";
import type { StudioContext } from "../requests.js";
import { startClusterCell, writeClusterError, type ClusterCellStart, type StartedClusterCell } from "./cluster-cell.js";
import { clusterLineIdOf } from "./cluster-names.js";
import { clusterOverlayOf } from "./cluster-overlay.js";
import { fetchClusterCellOf, mirrorFolderOf, storedUnscoredClusterCellOf } from "./cluster-score.js";
import { experimentPlaceOf, scoreInputOf } from "./experiment-place.js";
import { scoreCell } from "./score-cell.js";
import { acceptanceScoreOf } from "./score-acceptance.js";
import { storedChecksOf } from "./score-checks.js";
import { judgedCellOf } from "../experiment-judge-request.js";
import { cellFolderOf } from "../experiment-cell-folder.js";
import { homeExpanded } from "../expand-home.js";

const STUDIO = "studio";
const run = promisify(execFile);

/** The branch the cell's agent pushes its work to. */
export function cellBranchOf({ experiment, version, task, arm, replicate }: PlannedCell): string {
  return branchOf({ experiment, version, task, arm: armKeyOf(arm), replicate });
}

function branchOf({ experiment, version, task, arm, replicate }: Pick<ClusterCellPlace, "experiment" | "version" | "task" | "arm" | "replicate">): string {
  return `experiments/${experiment.id}/${version}/${task.id}/${arm}/rep-${replicate}`;
}

/** Starts a cell of a cluster experiment on its floor. A start the floor refuses, or a floor nobody reaches, gives an `error` cell rather than a refusal, so the experiment goes on. */
export async function startClusterCellOf(context: StudioContext, cell: PlannedCell): Promise<StartedClusterCell> {
  const { runs_on: runsOn } = cell.experiment;

  if (runsOn === "local") throw new Error(`${cell.name} does not run on a cluster`);
  const start = await clusterStartOf(context, cell, runsOn);

  try {
    const started = await startClusterCell(start);

    return { ...started, stored: started.stored.then(async (result) => {
      const settled = result?.state === "done" ? await fetchedOf(context, cell, result) : result;

      if (settled) await pushed(context, cell, settled);

      return settled;
    }) };
  } catch (cause) {
    const reason = `floor ${runsOn.floor} did not start ${cell.name}: ${cause instanceof Error ? cause.message : String(cause)}`;
    const result = writeClusterError(start, reason);

    return { run: "", cancel: async () => undefined, stored: pushed(context, cell, result).then(() => result) };
  }
}

/** The cell the agent's branch makes: fetched into its checkout and scored as a local cell, then deleted from the remote; a branch that is missing, does not start at `start_sha` or could not be fetched is written to `cell.json` as the cell. */
async function fetchedOf(context: StudioContext, cell: PlannedCell, result: CellResult): Promise<CellResult> {
  const { experiment, task, version, arm, replicate } = cell;

  return scoredClusterCellOf(context, { experiment, version, task, arm: armKeyOf(arm), replicate, resultFolder: cell.resultFolder }, result);
}

interface ClusterCellPlace {
  experiment: Experiment;
  version: string;
  task: Experiment["tasks"][number];
  arm: string;
  replicate: number;
  resultFolder: string;
}

const START_ERROR = "the pushed branch does not start at";
/** The results folders being scored from their branch now, so a cell is not scored twice at once. */
const fetching = new Set<string>();

async function scoredClusterCellOf(context: StudioContext, place: ClusterCellPlace, result: CellResult): Promise<CellResult> {
  return scoredFetchedOf(context, place, result, await fetchedBranchOf(context, place));
}

async function scoredFetchedOf(context: StudioContext, place: ClusterCellPlace, result: CellResult, fetched: FetchedBranch): Promise<CellResult> {
  if (fetched.pushed.kind !== "fetched") return storedUnscoredClusterCellOf(place.resultFolder, result, fetched.pushed, { startSha: place.task.start_sha, branch: fetched.branch });

  return scoredBranchOf(context, place, result, fetched);
}

/** Scores again in the background a done cell whose branch could not be fetched, while it may be; a branch that does not start at `start_sha` stays as it is. Hands over the cell when it is scored. */
export function scoreClusterCellLater(context: StudioContext, place: Omit<ClusterCellPlace, "resultFolder">, cell: CellResult, onScored: (cell: CellResult) => void): void {
  const resultFolder = cellFolderOf(context.collectionDir, place.experiment.id, place.version, cell);

  if (!isRetryable(cell, place.experiment) || fetching.has(resultFolder)) return;
  fetching.add(resultFolder);
  void retriedClusterCellOf(context, { ...place, resultFolder }, cell)
    .then(onScored, (cause: Error) => context.warn(`the branch of ${resultFolder} was not scored: ${cause.message}`))
    .finally(() => fetching.delete(resultFolder));
}

/** `scoredClusterCellOf` for a cell scored before, which a branch that is gone leaves as it is. */
async function retriedClusterCellOf(context: StudioContext, place: ClusterCellPlace, result: CellResult): Promise<CellResult> {
  if (await branchGoneOf(context, place)) return result;
  const fetched = await fetchedBranchOf(context, place);

  return fetched.pushed.kind === "missing" ? result : scoredFetchedOf(context, place, result, fetched);
}

/** Whether the remote answers that it has no `branch`, asked before the checkout is rebuilt so a kept checkout is not lost; a remote that does not answer is not "gone". */
async function branchGoneOf(context: StudioContext, place: ClusterCellPlace): Promise<boolean> {
  const { experiment } = place;
  const { env } = experimentPlaceOf(context, experiment);
  const { repo } = experiment.subject;

  try {
    const { stdout } = await run("git", ["ls-remote", "--heads", homeExpanded(repo), branchOf(place)], { env });

    return stdout.trim() === "";
  } catch {
    return false;
  }
}

type FetchedBranch = Awaited<ReturnType<typeof fetchedBranchOf>>;

async function fetchedBranchOf(context: StudioContext, place: ClusterCellPlace) {
  const { experiment, task } = place;
  const { root, env } = experimentPlaceOf(context, experiment);
  const branch = branchOf(place);
  const repo = homeExpanded(experiment.subject.repo);
  const fetched = await fetchClusterCellOf({
    root,
    experiment: experiment.id,
    version: place.version,
    task: task.id,
    arm: place.arm,
    replicate: place.replicate,
    startSha: task.start_sha,
    referenceShas: task.reference_sha === undefined ? [] : [task.reference_sha],
    repo,
    setup: experiment.subject.setup,
    env,
    branch,
  });

  return { ...fetched, root, env, branch, repo };
}

/** Scores the fetched branch as a local cell is scored, from the mirror of the subject, then deletes the branch from the remote. */
async function scoredBranchOf(context: StudioContext, place: ClusterCellPlace, result: CellResult, { checkout, root, env, branch, repo }: FetchedBranch): Promise<CellResult> {
  const { experiment, resultFolder } = place;
  const mirrored: Experiment = { ...experiment, subject: { ...experiment.subject, repo: mirrorFolderOf(root, experiment.id) } };
  const cells = await scoredCheckoutOf(context, { ...place, experiment: mirrored }, result, checkout);
  const cleanup = await deletedBranchOf(repo, branch, env);

  return cleanup === undefined ? cells.judged : keptWithCleanupError(resultFolder, cells, cleanup);
}

/** The fetched cell with the scores of a local one: reference, checks, acceptance and judge; `cell.json` has the reference. */
async function scoredCheckoutOf(context: StudioContext, place: ClusterCellPlace, result: CellResult, checkout: string): Promise<{ scored: CellResult; judged: CellResult }> {
  const { experiment, task, version, resultFolder } = place;
  const { reference, scoreError } = await scoreCell(scoreInputOf(experimentPlaceOf(context, experiment), { task, checkout, resultFolder }));
  const clean = { ...result };

  delete clean.score_error;
  const scored: CellResult = {
    ...clean,
    ...(reference === undefined ? {} : { reference }),
    ...(scoreError === undefined ? {} : { score_error: scoreError }),
    ...(task.expected_outcome === undefined ? {} : { outcome_matches: result.outcome === task.expected_outcome }),
  };

  writeCellJson(resultFolder, scored);
  const acceptance = await acceptanceScoreOf(scored, { ...experimentPlaceOf(context, experiment), version, resultFolder });

  return { scored, judged: await judgedCellOf(context, { experiment, cell: { ...scored, ...acceptance, ...storedChecksOf(resultFolder) }, version }) };
}

/** The cell with `cleanup_error`; `scored` is what `cell.json` holds, `judged` is what is pushed. */
function keptWithCleanupError(folder: string, { scored, judged }: { scored: CellResult; judged: CellResult }, cleanup: string): CellResult {
  writeCellJson(folder, { ...scored, cleanup_error: cleanup });

  return { ...judged, cleanup_error: cleanup };
}

/** Git's message when the remote refuses to delete `branch`; nothing when it is gone. */
async function deletedBranchOf(repo: string, branch: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  try {
    await run("git", ["push", repo, "--delete", branch], { env });

    return undefined;
  } catch (cause) {
    const { stderr, message } = cause as { stderr?: string; message: string };

    return (stderr || message).trim();
  }
}

/** A done cell of a cluster experiment that failed to fetch its branch, not one whose branch is not a descendant of `start_sha`. */
function isRetryable({ state, score_error: error }: CellResult, { runs_on: runsOn }: Experiment): boolean {
  return runsOn !== "local" && state === "done" && error !== undefined && !error.startsWith(START_ERROR);
}

function writeCellJson(folder: string, cell: CellResult): void {
  writeFileSync(join(folder, "cell.json.tmp"), JSON.stringify(cell, null, 2));
  renameSync(join(folder, "cell.json.tmp"), join(folder, "cell.json"));
}

async function pushed(context: StudioContext, { experiment }: PlannedCell, result: CellResult): Promise<void> {
  await pushScoredCell(context, experiment.id, result);
}

async function clusterStartOf(context: StudioContext, cell: PlannedCell, runsOn: { floor: string; cluster: string }): Promise<ClusterCellStart> {
  const { experiment, task, arm } = cell;
  const narrowed = await startableOverlayFor({ collectionDir: context.collectionDir, lineId: experiment.line, hostKeys: context.hostKeys, env: { ...process.env, ...context.runEnv } });

  return {
    floor: floorOf(context, runsOn.floor),
    floorName: runsOn.floor,
    clusterId: runsOn.cluster,
    overlay: clusterOverlayOf(narrowed, experiment, arm, runsOn.cluster),
    lineId: clusterLineIdOf(experiment),
    asked: askedOf(cell),
    cell: { task: task.id, arm: armKeyOf(arm), replicate: cell.replicate, permission: cell.permission },
    fingerprint: { station_version: cell.version, model: arm.model, ...(arm.effort ? { effort: arm.effort } : {}), start_sha: task.start_sha },
    resultFolder: cell.resultFolder,
    ...(cell.abandoned ? { abandoned: cell.abandoned } : {}),
  };
}

/** The floor `floors.json` names, with the token its `token_env` holds; both are empty for a floor it does not name, which the start then fails to reach. */
function floorOf(context: StudioContext, name: string): { url: string; token: string } {
  const entry = floorsOf().find((each) => each.name === name);
  const env = { ...process.env, ...context.runEnv };

  return { url: entry?.url ?? "", token: env[entry?.token_env ?? ""] ?? "" };
}

function askedOf(cell: PlannedCell): Record<string, Item> {
  const { experiment, task, experimentFolder } = cell;
  const branch = cellBranchOf(cell);
  const needs = Object.entries(task.needs).map(([name, { file, value, git }]: [string, Partial<Record<"file" | "value" | "git", string>>]): [string, Item] => {
    if (file !== undefined) return [name, { kind: "file", ref: resolve(experimentFolder, file), by: STUDIO }];
    if (git !== undefined) return [name, { kind: "git", ref: `${repoRefOfUrl(experiment.subject.repo)}@${branch}`, sha: task.start_sha, by: STUDIO }];

    return [name, { kind: "value", ref: value ?? "", by: STUDIO }];
  });

  return { ...Object.fromEntries(needs), experiment_branch: { kind: "value", ref: branch, by: STUDIO } };
}
