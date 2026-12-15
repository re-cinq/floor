import { execFile as execFileCallback } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { vendorOf } from "@floor/agent-runner/vendor";
import { armKeyOf, type Cell, type Experiment } from "@re-cinq/floor-pipeline";
import type { CellResult, Effort, Request, RunLine } from "../protocol.js";
import { startAgentRun, type AgentRun } from "./agent-run.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { enforceCellSegment, experimentsDirOf, readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment, problemsOf } from "./experiment-problems.js";
import { cellCheckoutFolderOf, cellCheckoutOf, cellCodexHomeOf, cellRunFolderOf, instructionFileAboveOf } from "./experiments/cell-checkout.js";
import { startClusterCellOf } from "./experiments/cluster-run.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { cellResultOf } from "./experiments/cell-result.js";
import { homeExpanded } from "./expand-home.js";
import { judgedCellOf } from "./experiment-judge-request.js";
import { pushScoredCell } from "./experiment-results-request.js";
import { experimentPlaceOf, scoreInputOf } from "./experiments/experiment-place.js";
import { acceptanceScoreOf } from "./experiments/score-acceptance.js";
import { makeCodexHome } from "./experiments/codex-home.js";
import { storedChecksOf } from "./experiments/score-checks.js";
import { scoreCell } from "./experiments/score-cell.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler, StudioContext } from "./requests.js";
import { previewOf, type PreviewedNode } from "./run-preview-request.js";

const execFile = promisify(execFileCallback);

const CLI_VERSION_TIMEOUT_MS = 10_000;

const running = new Set<string>();

export type ExperimentRunCellRequest = Extract<Request, { type: "experiment.run_cell" }>;

type Task = Experiment["tasks"][number];
type Need = Partial<Record<"file" | "value" | "git", string>>;

/** One cell that may run: what the experiment says of it, and where its results and its checkout go. */
export interface PlannedCell {
  name: string;
  experiment: Experiment;
  task: Task;
  arm: Experiment["arms"][number];
  replicate: number;
  permission: CellResult["permission"];
  version: string;
  experimentFolder: string;
  resultFolder: string;
  /** Asked once the agent has ended: true when the results are to be dropped, as when the experiment was cancelled. */
  abandoned?: () => boolean;
}

/** Runs one cell: refuses one that cannot run, else starts the agent in its own checkout and answers with its run. */
export const experimentRunCellHandler: Handler<ExperimentRunCellRequest> = {
  type: "experiment.run_cell",
  handle: async (context, request) => {
    const cell = await plannedCellOf(context, request);

    enforce(!running.has(cell.resultFolder), `${cell.name} is already running`);
    running.add(cell.resultFolder);

    try {
      const { run, stored } = await startCell(context, cell);

      void stored
        .catch((cause: Error) => context.warn(`the results of ${cell.name} were not written: ${cause.message}`))
        .finally(() => running.delete(cell.resultFolder));

      return { run };
    } catch (error) {
      running.delete(cell.resultFolder);
      throw error;
    }
  },
};

async function plannedCellOf(context: StudioContext, request: ExperimentRunCellRequest): Promise<PlannedCell> {
  const { experiment_id: id, replicate, permission } = request;
  const experiment = await soundExperimentOf(context, id);

  enforceCellSegment("task", request.task);
  enforceCellSegment("arm", request.arm);
  const name = `${request.task}/${request.arm}/rep-${replicate}`;
  const task = experiment.tasks.find((candidate) => candidate.id === request.task);
  const arm = experiment.arms.find((candidate) => armKeyOf(candidate) === request.arm);

  enforce(task && arm && isReplicateOf(experiment, replicate), `${name} is not a cell of ${id}`);
  const experimentFolder = join(experimentsDirOf(context.collectionDir), id);

  enforceNeedsInside(experimentFolder, task);
  const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);
  const resultFolder = cellFolderOf(context.collectionDir, id, version, { task: task.id, arm: request.arm, replicate });

  enforce(!existsSync(join(resultFolder, "cell.json")), `${name} already has a result`);

  return { name, experiment, task, arm, replicate, permission, version, experimentFolder, resultFolder };
}

/** A cell of the plan of a sound experiment, ready to start. */
export function plannedCellFor(context: StudioContext, experiment: Experiment, cell: Cell, { version, permission }: { version: string; permission: CellResult["permission"] }): PlannedCell {
  const task = experiment.tasks.find((candidate) => candidate.id === cell.task);
  const arm = experiment.arms.find((candidate) => armKeyOf(candidate) === cell.arm);

  enforce(task && arm, `${cell.task}/${cell.arm}/rep-${cell.replicate} is not a cell of ${experiment.id}`);

  return {
    name: `${cell.task}/${cell.arm}/rep-${cell.replicate}`,
    experiment,
    task,
    arm,
    replicate: cell.replicate,
    permission,
    version,
    experimentFolder: join(experimentsDirOf(context.collectionDir), experiment.id),
    resultFolder: cellFolderOf(context.collectionDir, experiment.id, version, cell),
  };
}

/** Refuses an experiment whose tasks or arms could not be cells, or whose needs leave its folder. */
export function enforceCellsStartable(context: StudioContext, experiment: Experiment): void {
  const experimentFolder = join(experimentsDirOf(context.collectionDir), experiment.id);

  for (const task of experiment.tasks) {
    enforceCellSegment("task", task.id);
    enforceNeedsInside(experimentFolder, task);
  }

  for (const arm of experiment.arms) enforceCellSegment("arm", armKeyOf(arm));
}

export async function soundExperimentOf(context: StudioContext, id: string): Promise<Experiment> {
  const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
  const problems = await problemsOf(context, experiment);

  enforce(problems.length === 0, problems.join("; "));

  return experiment;
}

function isReplicateOf({ replicates }: Experiment, replicate: number): boolean {
  return Number.isInteger(replicate) && replicate >= 1 && replicate <= replicates;
}

function enforceNeedsInside(folder: string, task: Task): void {
  const escaping = needsOf(task).find(([, { file }]) => file !== undefined && leaves(folder, file));

  enforce(!escaping, `task ${task.id} need ${escaping?.[0]} leaves the experiment folder`);
}

function needsOf({ needs }: Task): [string, Need][] {
  return Object.entries(needs);
}

function leaves(folder: string, file: string): boolean {
  const [first] = relative(folder, resolve(folder, file)).split(sep);

  return first === "..";
}

/** The agent's run, and `stored`, which settles once the cell's results are on disk and sent to the pages. */
export async function startCell(context: StudioContext, cell: PlannedCell): Promise<{ run: string; stored: Promise<unknown>; cancel?: (reason: string) => Promise<void> }> {
  if (cell.experiment.runs_on !== "local") return startClusterCellOf(context, cell);
  const checkout = await checkoutOf(context, cell);
  const folder = cellRunFolderOf(checkout);
  const previewed = await previewOf(await context.readCollection(), {
    line: cell.experiment.line,
    node: cell.experiment.station,
    fixture: fixtureOf(cell, checkout),
    folder,
    permission: cell.permission,
    model: cell.arm.model,
    effort: effortOf(cell.arm.effort),
  }, context.launcherNameFor);
  const cliVersion = await cliVersionOf(previewed.preview, envOf(context));
  const startedAt = new Date();
  const agent = await startAgentRun(context, await withCodexHome(previewed, cellCodexHomeOf(checkout), envOf(context)), { node: cell.experiment.station, folder });

  return { run: agent.run, stored: storeCell(context, { cell, agent, previewed, cliVersion, startedAt, checkout }) };
}

/** The station as previewed, with a codex home of its own when codex runs it. */
async function withCodexHome(previewed: PreviewedNode, home: string, env: NodeJS.ProcessEnv): Promise<PreviewedNode> {
  const { preview, model } = previewed;

  if (vendorOf(model) !== "codex") return previewed;
  await makeCodexHome(home, env);

  return { ...previewed, preview: { ...preview, env: { CODEX_HOME: home, ...preview.env } } };
}

interface StartedCell {
  cell: PlannedCell;
  agent: AgentRun;
  previewed: PreviewedNode;
  cliVersion: string;
  startedAt: Date;
  checkout: string;
}

async function storeCell(context: StudioContext, started: StartedCell): Promise<void> {
  const { cell, agent, previewed, startedAt } = started;
  const ending = await agent.ended;

  if (cell.abandoned?.()) return;
  const record = context.runs.get(agent.run);
  const lines = record?.lines ?? [];
  const { task, arm, replicate, permission } = cell;
  const ended = cellResultOf({
    cell: { task: task.id, arm: armKeyOf(arm), replicate, permission, fingerprint: fingerprintOf(started) },
    ending,
    lines,
    outcomes: previewed.station.outcomes,
    wallMs: Date.now() - startedAt.getTime(),
    startedAt: startedAt.toISOString(),
    price: previewed.price,
  });

  const result = ended.state === "done" ? { ...ended, ...(await scoresOf(context, started, ended.outcome)) } : ended;

  writeCell(cell.resultFolder, result, lines);
  const score = await acceptanceScoreOf(result, { ...experimentPlaceOf(context, cell.experiment), version: cell.version, resultFolder: cell.resultFolder });
  const judged = await judgedCellOf(context, { experiment: cell.experiment, cell: { ...result, ...score, ...storedChecksOf(cell.resultFolder) }, version: cell.version });

  await pushScoredCell(context, cell.experiment.id, judged);
}

/** What a finished cell's change and its task say of it. A cell that cannot be scored, as when the agent broke its checkout, keeps its result and says why. */
async function scoresOf(context: StudioContext, started: StartedCell, outcome: string | undefined): Promise<Pick<CellResult, "reference" | "outcome_matches" | "score_error">> {
  const { expected_outcome: expected } = started.cell.task;
  const { reference, scoreError } = await scorersOf(context, started);
  const scored = { ...(reference === undefined ? {} : { reference }), ...(scoreError === undefined ? {} : { score_error: scoreError }) };

  return { ...scored, ...(expected === undefined ? {} : { outcome_matches: outcome === expected }) };
}

/** Runs the scorers of a finished cell: the patch and reference, and the subject's checks when it has any. */
async function scorersOf(context: StudioContext, { cell, checkout }: StartedCell) {
  const { experiment, task, resultFolder } = cell;

  mkdirSync(resultFolder, { recursive: true });

  return scoreCell(scoreInputOf(experimentPlaceOf(context, experiment), { task, checkout, resultFolder }));
}

function fingerprintOf({ cell, previewed, cliVersion }: StartedCell): CellResult["fingerprint"] {
  return {
    station_version: cell.version,
    prompt_sha256: createHash("sha256").update(previewed.preview.prompt).digest("hex"),
    model: previewed.model,
    ...(previewed.effort ? { effort: previewed.effort } : {}),
    cli_version: cliVersion,
    start_sha: cell.task.start_sha,
  };
}

/** The environment the agent gets, so that git, the setup and the version asked for see the same tools. */
function envOf(context: StudioContext): NodeJS.ProcessEnv {
  return { ...process.env, ...context.runEnv };
}

function effortOf(effort: string | undefined): Effort | undefined {
  return effort === "low" || effort === "medium" || effort === "high" ? effort : undefined;
}

function fixtureOf({ task, experimentFolder }: PlannedCell, checkout: string): Record<string, string> {
  const filled = needsOf(task).map(([name, { file, value = "", git }]): [string, string] => {
    if (file !== undefined) return [name, resolve(experimentFolder, file)];

    return [name, git === undefined ? value : checkout];
  });

  return Object.fromEntries(filled);
}

async function cliVersionOf({ command: [program = ""] }: PreviewedNode["preview"], env: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFile(program, ["--version"], { env, timeout: CLI_VERSION_TIMEOUT_MS }).catch(() => ({ stdout: "" }));
  const [first = ""] = stdout.split("\n");

  return first.trim();
}

/** `cell.json` comes last and whole: a cell that has one is finished. An `acceptance.json` left by an earlier run of the cell says nothing of this one, and goes. */
function writeCell(folder: string, result: CellResult, lines: RunLine[]): void {
  const transcript = lines.filter(({ stream }) => stream === "stdout").map(({ text }) => `${text}\n`).join("");

  mkdirSync(folder, { recursive: true });
  rmSync(join(folder, "acceptance.json"), { force: true });
  rmSync(join(folder, "judge.json"), { force: true });
  writeFileSync(join(folder, "transcript.jsonl"), transcript);
  writeFileSync(join(folder, "cell.json.tmp"), JSON.stringify(result, null, 2));
  renameSync(join(folder, "cell.json.tmp"), join(folder, "cell.json"));
}

export function checkoutOf(context: StudioContext, { experiment, task, arm, replicate, version }: PlannedCell): Promise<string> {
  const root = cellsRootOf(context.collectionDir);
  const place = { root, experiment: experiment.id, version, task: task.id, arm: armKeyOf(arm), replicate };
  const above = instructionFileAboveOf(cellCheckoutFolderOf(place));

  enforce(above === undefined, `${above} sits above the cells folder, and the agent would read it`);

  return cellCheckoutOf({ ...place, startSha: task.start_sha, repo: homeExpanded(experiment.subject.repo), setup: experiment.subject.setup, env: envOf(context) });
}
