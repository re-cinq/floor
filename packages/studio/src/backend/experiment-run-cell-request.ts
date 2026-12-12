import { execFile as execFileCallback } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { cellsOf } from "@re-cinq/floor-pipeline";
import type { CellResult, Effort, Request, RunLine } from "../protocol.js";
import { startAgentRun } from "./agent-run.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { enforceCellSegment, experimentsDirOf, readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment, problemsOf } from "./experiment-problems.js";
import { cellCheckoutOf, instructionFileAboveOf } from "./experiments/cell-checkout.js";
import { cellResultOf } from "./experiments/cell-result.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler } from "./requests.js";
import { previewOf } from "./run-preview-request.js";

const execFile = promisify(execFileCallback);

const PACK_HASH_LENGTH = 12;

const running = new Set<string>();

export type ExperimentRunCellRequest = Extract<Request, { type: "experiment.run_cell" }>;

/** Runs one cell: refuses one that cannot run, else starts the agent in its own checkout and answers with its run. */
export const experimentRunCellHandler: Handler<ExperimentRunCellRequest> = {
  type: "experiment.run_cell",
  handle: async (context, request) => {
    const { experiment_id: id, task, arm, replicate, permission } = request;
    const { experiment, version, name } = await checkedCell(context, request);
    const key = join(context.collectionDir, id, version, name);

    enforce(!running.has(key), `${name} is already running`);
    running.add(key);

    try {
      const checkout = await prepared(context, { id, task, arm, replicate, version, experiment });
      const started = await startedCell(context, { experiment, id, task, arm, replicate, permission, version, checkout });

      void started.finished.finally(() => running.delete(key));

      return { run: started.run };
    } catch (error) {
      running.delete(key);
      throw error;
    }
  },
};

type Context = Parameters<Handler<ExperimentRunCellRequest>["handle"]>[0];

/** Refuses a cell that cannot run, else answers with the stored experiment and the station version its result belongs to. */
async function checkedCell(context: Context, request: ExperimentRunCellRequest): Promise<{ experiment: ReturnType<typeof parsedExperiment>; version: string; name: string }> {
  const { experiment_id: id, task, arm, replicate } = request;
  const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
  const problems = await problemsOf(context, experiment);

  enforce(problems.length === 0, problems.join("; "));
  enforceCellSegment("task", task);
  enforceCellSegment("arm", arm);
  const name = `${task}/${arm}/rep-${replicate}`;

  enforce(cellsOf(experiment).some((cell) => cell.task === task && cell.arm === arm && cell.replicate === replicate), `${name} is not a cell of ${id}`);
  const escaping = escapingNeedOf(join(experimentsDirOf(context.collectionDir), id), findTask(experiment.tasks, task));

  enforce(escaping === undefined, escaping ?? "");
  const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);

  enforce(!existsSync(join(cellFolderOf(context.collectionDir, id, version, { task, arm, replicate }), "cell.json")), `${name} already has a result`);

  return { experiment, version, name };
}

/** The first need of the task that names a file outside the experiment's folder, as a refusal text. */
function escapingNeedOf(folder: string, task: { id: string; needs: Record<string, Partial<Record<string, string>>> }): string | undefined {
  const escaping = Object.entries(task.needs).find(([, { file }]) => file !== undefined && relative(folder, resolve(folder, file)).startsWith(".."));

  return escaping && `task ${task.id} need ${escaping[0]} leaves the experiment folder`;
}

function findTask<T extends { id: string }>(tasks: T[], id: string): T {
  return tasks.find((candidate) => candidate.id === id) ?? ({ id, needs: {}, start_sha: "" } as unknown as T);
}

interface StartedCell {
  run: string;
  finished: Promise<void>;
}

interface CellInput {
  experiment: ReturnType<typeof parsedExperiment>;
  id: string;
  task: string;
  arm: string;
  replicate: number;
  permission: CellResult["permission"];
  version: string;
  checkout: { folder: string; startSha: string };
}

async function startedCell(context: Context, input: CellInput): Promise<StartedCell> {
  const { experiment, id, task, arm, replicate, permission, version, checkout } = input;
  const { needs } = findTask(experiment.tasks, task);
  const armSpec = experiment.arms.find((candidate) => (candidate.effort ? `${candidate.model}-${candidate.effort}` : candidate.model) === arm);
  const folder = `${checkout.folder}.run`;
  const previewed = await previewOf(await context.readCollection(), {
    line: experiment.line,
    node: experiment.station,
    fixture: fixtureOf(join(experimentsDirOf(context.collectionDir), id), needs, checkout.folder),
    folder,
    permission,
    model: armSpec?.model,
    effort: effortOf(armSpec?.effort),
  }, context.launcherNameFor);
  const { command, prompt } = previewed.preview;
  const { runs } = context;
  const env = { ...process.env, ...context.runEnv };
  const startedAt = new Date();
  const agent = await startAgentRun(context, previewed, { node: experiment.station, folder });
  const cell = { task, arm, replicate, permission, fingerprint: { station_version: version, prompt_sha256: createHash("sha256").update(prompt).digest("hex"), model: previewed.model, ...(previewed.effort ? { effort: previewed.effort } : {}), cli_version: await cliVersionOf(command[0], env), start_sha: checkout.startSha } };
  const finished = agent.ended.then(async (ending) => {
    const lines = runs.get(agent.run)?.lines ?? [];
    const result = cellResultOf({ cell, ending, lines, outcomes: previewed.station.outcomes, wallMs: Date.now() - startedAt.getTime(), startedAt: startedAt.toISOString() });

    writeCell(cellFolderOf(context.collectionDir, id, version, cell), result, lines);
    context.broadcast({ type: "experiment.cell", experiment_id: id, cell: result });
  });

  return { run: agent.run, finished };
}

function effortOf(effort: string | undefined): Effort | undefined {
  return effort === "low" || effort === "medium" || effort === "high" ? effort : undefined;
}

function fixtureOf(experimentFolder: string, needs: Record<string, Partial<Record<string, string>>>, checkout: string): Record<string, string> {
  const entries = Object.entries(needs).map(([name, { file, value, git }]): [string, string] => [name, file === undefined ? (git === undefined ? (value ?? "") : checkout) : resolve(experimentFolder, file)]);

  return Object.fromEntries(entries);
}

async function cliVersionOf(command: string | undefined, env: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFile(command ?? "", ["--version"], { env }).catch(() => ({ stdout: "" }));

  const [first = ""] = stdout.split("\n");

  return first.trim();
}

function writeCell(folder: string, result: CellResult, lines: RunLine[]): void {
  const transcript = lines.filter(({ stream }) => stream === "stdout").map(({ text }) => `${text}\n`).join("");

  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "transcript.jsonl"), transcript);
  writeFileSync(join(folder, "cell.json.tmp"), JSON.stringify(result, null, 2));
  renameSync(join(folder, "cell.json.tmp"), join(folder, "cell.json"));
}

async function prepared(
  context: Parameters<Handler<ExperimentRunCellRequest>["handle"]>[0],
  { id, task, arm, replicate, version, experiment }: { id: string; task: string; arm: string; replicate: number; version: string; experiment: ReturnType<typeof parsedExperiment> },
): Promise<{ folder: string; startSha: string }> {
  const cellsRoot = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "floor-studio", "cells");
  const above = instructionFileAboveOf(cellsRoot);

  enforce(above === undefined, `${above} sits above the cells folder, and the agent would read it`);
  const { start_sha: startSha } = findTask(experiment.tasks, task);

  const folder = await cellCheckoutOf({
    root: join(cellsRoot, createHash("sha256").update(realpathSync(context.collectionDir)).digest("hex").slice(0, PACK_HASH_LENGTH)),
    experiment: id,
    task,
    startSha,
    repo: experiment.subject.repo,
    setup: experiment.subject.setup,
    env: process.env,
    version,
    arm,
    replicate,
  });

  return { folder, startSha };
}
