import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { cellsOf } from "@re-cinq/floor-pipeline";
import type { Request } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { experimentsDirOf, readStoredExperiment } from "./experiment-file.js";
import { parsedExperiment, problemsOf } from "./experiment-problems.js";
import { cellCheckoutOf, instructionFileAboveOf } from "./experiments/cell-checkout.js";
import { stationVersionOf } from "./experiments/station-version.js";
import type { Handler } from "./requests.js";

/** The first need of the task that names a file outside the experiment's folder, as a refusal text. */
function escapingNeedOf(folder: string, task: { id: string; needs: Record<string, Partial<Record<string, string>>> }): string | undefined {
  const escaping = Object.entries(task.needs).find(([, { file }]) => file !== undefined && relative(folder, resolve(folder, file)).startsWith(".."));

  return escaping && `task ${task.id} need ${escaping[0]} leaves the experiment folder`;
}

const PACK_HASH_LENGTH = 12;

function findTask<T extends { id: string }>(tasks: T[], id: string): T {
  return tasks.find((candidate) => candidate.id === id) ?? ({ id, needs: {}, start_sha: "" } as unknown as T);
}

const running = new Set<string>();

export type ExperimentRunCellRequest = Extract<Request, { type: "experiment.run_cell" }>;

/** Refuses a cell that cannot run; starting the agent in its own checkout is not built yet. */
export const experimentRunCellHandler: Handler<ExperimentRunCellRequest> = {
  type: "experiment.run_cell",
  handle: async (context, { experiment_id: id, task, arm, replicate }) => {
    const experiment = { ...parsedExperiment(readStoredExperiment(context.collectionDir, id)), id };
    const problems = await problemsOf(context, experiment);

    enforce(problems.length === 0, problems.join("; "));
    const name = `${task}/${arm}/rep-${replicate}`;

    enforce(cellsOf(experiment).some((cell) => cell.task === task && cell.arm === arm && cell.replicate === replicate), `${name} is not a cell of ${id}`);
    const escaping = escapingNeedOf(join(experimentsDirOf(context.collectionDir), id), findTask(experiment.tasks, task));

    enforce(escaping === undefined, escaping ?? "");
    const version = stationVersionOf(await context.readCollection(), experiment.line, experiment.station);

    enforce(!existsSync(join(cellFolderOf(context.collectionDir, id, version, { task, arm, replicate }), "cell.json")), `${name} already has a result`);

    const key = join(context.collectionDir, id, version, name);

    enforce(!running.has(key), `${name} is already running`);
    running.add(key);

    try {
      await prepared(context, { id, task, arm, replicate, version, experiment });
    } finally {
      running.delete(key);
    }

    throw new Error(`${name} cannot start yet: running a cell is not built`);
  },
};

async function prepared(
  context: Parameters<Handler<ExperimentRunCellRequest>["handle"]>[0],
  { id, task, arm, replicate, version, experiment }: { id: string; task: string; arm: string; replicate: number; version: string; experiment: ReturnType<typeof parsedExperiment> },
): Promise<void> {
  const cellsRoot = join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "floor-studio", "cells");
  const above = instructionFileAboveOf(cellsRoot);

  enforce(above === undefined, `${above} sits above the cells folder, and the agent would read it`);
  const { start_sha: startSha } = findTask(experiment.tasks, task);

  await cellCheckoutOf({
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
}
