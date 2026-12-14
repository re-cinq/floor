import { rmSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { vendorOf } from "@floor/agent-runner/vendor";
import { runOrderOf, type Cell, type Experiment } from "@re-cinq/floor-pipeline";
import type { CellResult, Progress, Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment } from "./experiment-problems.js";
import { checkoutOf, enforceCellsStartable, plannedCellFor, soundExperimentOf, startCell, type PlannedCell } from "./experiment-run-cell-request.js";
import { storedCellOf } from "./experiment-results-request.js";
import { storedJudgeOf } from "./experiments/judge-cell.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler, StudioContext } from "./requests.js";
import { cancelRun } from "./run-cancel-request.js";

export type ExperimentStartRequest = Extract<Request, { type: "experiment.start" }>;
export type ExperimentCancelRequest = Extract<Request, { type: "experiment.cancel" }>;
export type ExperimentProgressRequest = Extract<Request, { type: "experiment.progress" }>;

/** What one start of an experiment is doing, in memory only: the files say what was done. */
interface Drive {
  version: string;
  state: "running" | "cancelled" | "budget_reached" | "finished";
  cancelled: boolean;
  /** The cells being run, by name, with the run of each once its agent has started. */
  active: Map<string, { vendor: string; run?: string; cancel?: (reason: string) => Promise<void> }>;
  settled: Promise<void>;
}

/** The drives of each studio, by experiment id. */
const drives = new WeakMap<object, Map<string, Drive>>();

function drivesOf(context: StudioContext): Map<string, Drive> {
  const found = drives.get(context.runs) ?? new Map<string, Drive>();

  drives.set(context.runs, found);

  return found;
}

const nameOf = ({ task, arm, replicate }: Cell): string => `${task}/${arm}/rep-${replicate}`;

/** Runs the cells of the plan that have no results, at most `parallel` at once, and answers with how many there are. */
export const experimentStartHandler: Handler<ExperimentStartRequest> = {
  type: "experiment.start",
  handle: async (context, { experiment_id: id, permission, rerun_errors: rerunErrors = false }) => {
    const all = drivesOf(context);

    enforce(all.get(id)?.state !== "running", `${id} is already running`);
    const before = all.get(id);
    const drive: Drive = { version: "", state: "running", cancelled: false, active: new Map(), settled: Promise.resolve() };

    all.set(id, drive);

    try {
      return await begin(context, { id, permission, rerunErrors }, drive);
    } catch (error) {
      restore(all, id, before);
      throw error;
    }
  },
};

function restore(all: Map<string, Drive>, id: string, before: Drive | undefined): void {
  if (before) all.set(id, before);
  if (!before) all.delete(id);
}

interface Begin {
  id: string;
  permission: CellResult["permission"];
  rerunErrors: boolean;
}

async function begin(context: StudioContext, { id, permission, rerunErrors }: Begin, drive: Drive): Promise<{ started: string; cells: number }> {
  const experiment = await soundExperimentOf(context, id);
  const version = await versionOf(context, experiment);
  const planned = plannedCellsOf(context, experiment, { version, permission, rerunErrors });

  enforceCellsStartable(context, experiment);
  await checkTasksPrepared(context, planned);
  if (rerunErrors) for (const { resultFolder } of planned) rmSync(resultFolder, { recursive: true, force: true });

  drive.version = version;
  for (const cell of planned) cell.abandoned = () => drive.cancelled;
  drive.settled = runCells(context, experiment, planned, drive).catch((cause: Error) => {
    context.warn(`${id} stopped: ${cause.message}`);
    drive.state = "finished";
  });
  broadcastProgress(context, experiment, drive);

  return { started: id, cells: planned.length };
}

/** The cells still to run, in run order, once the start is known to have something to do and money to do it with. */
function plannedCellsOf(context: StudioContext, experiment: Experiment, { version, permission, rerunErrors }: { version: string; permission: CellResult["permission"]; rerunErrors: boolean }): PlannedCell[] {
  const progress = progressFor(context, experiment, version, undefined);
  const wanted = namesInState(progress, rerunErrors ? "error" : "waiting");

  enforce(wanted.size > 0, `${experiment.id} has nothing left to run`);
  enforce(progress.spent_usd < experiment.budget_usd, `${experiment.id} has reached its budget of $${experiment.budget_usd}`);

  return runOrderOf(experiment)
    .filter((cell) => wanted.has(nameOf(cell)))
    .map((cell) => plannedCellFor(context, experiment, cell, { version, permission }));
}

function namesInState({ cells }: Progress, state: Progress["cells"][number]["state"]): Set<string> {
  return new Set(cells.filter((cell) => cell.state === state).map(nameOf));
}

/** Makes the first checkout of each task, so that a repository, a setup or a file above the cells that fails stops the start before any agent runs. */
async function checkTasksPrepared(context: StudioContext, planned: PlannedCell[]): Promise<void> {
  const firsts = [...new Map(planned.map((cell) => [cell.task.id, cell])).values()];

  for (const cell of firsts) if (cell.experiment.runs_on === "local") await checkoutOf(context, cell);
}

/** Starts cells as slots free up, then settles the drive's state once the last agent has stopped. */
async function runCells(context: StudioContext, experiment: Experiment, planned: PlannedCell[], drive: Drive): Promise<void> {
  const waiting = [...planned];
  const inFlight = new Set<Promise<void>>();
  const slots = Math.max(1, experiment.parallel);
  const mayStart = () => !drive.cancelled && waiting.length > 0 && progressFor(context, experiment, drive.version, drive).spent_usd < experiment.budget_usd;

  while (mayStart()) {
    fillSlots(context, experiment, { waiting, inFlight, slots }, drive);
    if (inFlight.size === 0) break;
    await Promise.race(inFlight);
  }

  await Promise.all(inFlight);
  drive.state = settledStateOf(drive, waiting.length);
  broadcastProgress(context, experiment, drive);
}

function settledStateOf(drive: Drive, left: number): Drive["state"] {
  if (drive.cancelled) return "cancelled";

  return left > 0 ? "budget_reached" : "finished";
}

interface Lanes {
  waiting: PlannedCell[];
  inFlight: Set<Promise<void>>;
  slots: number;
}

/** Starts the next cells, by vendor, until every slot is taken or no cell is left. */
function fillSlots(context: StudioContext, experiment: Experiment, { waiting, inFlight, slots }: Lanes, drive: Drive): void {
  const free = Math.min(slots - inFlight.size, waiting.length);

  for (let taken = 0; taken < free && !drive.cancelled; taken++) {
    const next = waiting.splice(nextIndexOf(waiting, drive), 1).at(0);

    if (next) {
      const running: Promise<void> = launch(context, experiment, next, drive).finally(() => inFlight.delete(running));

      inFlight.add(running);
    }
  }
}

/** The first cell in order whose vendor has the fewest cells running, so that one slow vendor does not hold the rest back. */
function nextIndexOf(waiting: PlannedCell[], drive: Drive): number {
  const running = [...drive.active.values()].map(({ vendor }) => vendor);
  const countOf = (cell: PlannedCell) => running.filter((vendor) => vendor === laneOf(cell)).length;
  const fewest = Math.min(...waiting.map(countOf));

  return waiting.findIndex((cell) => countOf(cell) === fewest);
}

/** The vendor lane of a cell: a cluster has its own capacity, so its cells all share one lane and wait on none. */
function laneOf({ experiment, arm }: PlannedCell): string {
  return experiment.runs_on === "local" ? vendorOf(arm.model) : "cluster";
}

/** Stops a cell's agent, on the floor for a cell of a cluster. */
async function cancelCell(context: StudioContext, { run, cancel }: { run?: string; cancel?: (reason: string) => Promise<void> }): Promise<void> {
  if (cancel) {
    await cancel("experiment cancelled").catch(() => undefined);

    return;
  }

  if (run !== undefined) cancelRun(context.runs, run);
}

async function launch(context: StudioContext, experiment: Experiment, cell: PlannedCell, drive: Drive): Promise<void> {
  const active: { vendor: string; run?: string; cancel?: (reason: string) => Promise<void> } = { vendor: laneOf(cell) };

  drive.active.set(cell.name, active);
  broadcastProgress(context, experiment, drive);

  try {
    const { run, stored, cancel } = await startCell(context, cell);

    active.run = run;
    if (cancel) active.cancel = cancel;
    if (drive.cancelled) await cancelCell(context, active);
    broadcastProgress(context, experiment, drive);
    await stored.catch((cause: Error) => context.warn(`the results of ${cell.name} were not written: ${cause.message}`));
  } catch (cause) {
    context.warn(`${cell.name} did not start: ${cause instanceof Error ? cause.message : String(cause)}`);
  } finally {
    drive.active.delete(cell.name);
    broadcastProgress(context, experiment, drive);
  }
}

/** Stops the agents of a running experiment, and answers once they have. */
export const experimentCancelHandler: Handler<ExperimentCancelRequest> = {
  type: "experiment.cancel",
  handle: async (context, { experiment_id: id }) => {
    const drive = drivesOf(context).get(id);

    enforce(drive?.state === "running", `${id} is not running`);
    drive.cancelled = true;
    await Promise.all([...drive.active.values()].map((active) => cancelCell(context, active)));
    await drive.settled;

    return { cancelled: id };
  },
};

/** How far the experiment has got, worked out from the files and from what this studio is running. */
export const experimentProgressHandler: Handler<ExperimentProgressRequest> = {
  type: "experiment.progress",
  handle: async (context, { experiment_id: id }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };

    return progressFor(context, experiment, await versionOf(context, experiment), drivesOf(context).get(id));
  },
};

async function versionOf(context: StudioContext, { line, station }: Experiment): Promise<string> {
  return stationVersionOf(await context.readCollection(), line, station);
}

function broadcastProgress(context: StudioContext, experiment: Experiment, drive: Drive): void {
  context.broadcast({ type: "experiment.progress", progress: progressFor(context, experiment, drive.version, drive) });
}

function progressFor(context: StudioContext, experiment: Experiment, version: string, drive: Drive | undefined): Progress {
  const current = drive?.version === version ? drive : undefined;
  const cells = runOrderOf(experiment).map((cell) => {
    const stored = storedCellOf(join(cellFolderOf(context.collectionDir, experiment.id, version, cell), "cell.json")).at(0);

    return { cell, stored, active: current?.active.get(nameOf(cell)) };
  });
  const finished = cells.flatMap(({ cell, stored }) => (stored ? [{ stored, judge: storedJudgeOf(cellFolderOf(context.collectionDir, experiment.id, version, cell)) }] : []));
  const costs = finished.map(({ stored }) => stored.cost_usd);
  const judgeCost = finished.reduce((sum, { judge }) => sum + (judge?.cost_usd ?? 0), 0);

  return {
    experiment_id: experiment.id,
    state: current?.state ?? "idle",
    version,
    cells: cells.map(({ cell, stored, active }) => cellProgressOf(cell, stored, active)),
    spent_usd: costs.reduce<number>((sum, cost) => sum + (cost ?? 0), judgeCost),
    uncosted: costs.filter((cost) => cost === undefined).length,
  };
}

function cellProgressOf(cell: Cell, stored: CellResult | undefined, active: { run?: string } | undefined): Progress["cells"][number] {
  if (stored) return { ...cell, state: stored.state, ...(stored.outcome === undefined ? {} : { outcome: stored.outcome }), ...(stored.reason === undefined ? {} : { reason: stored.reason }) };
  if (active?.run !== undefined) return { ...cell, state: "running", run: active.run };

  return { ...cell, state: "waiting" };
}
