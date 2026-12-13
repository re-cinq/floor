import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { armKeyOf, type Experiment } from "@re-cinq/floor-pipeline";
import type { CollectionView } from "../../view.js";

const run = promisify(execFile);

/** The model in lower case with every character outside `a-z0-9-` turned into `-`. */
export function modelSlugOf(model: string): string {
  return model.toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

export function clusterLineIdOf({ id, station }: Pick<Experiment, "id" | "station">): string {
  return `experiment--${id}--${station}`;
}

export function clusterAgentIdOf(agent: string, { model, effort }: Experiment["arms"][number]): string {
  return [agent, modelSlugOf(model), ...(effort ? [effort] : [])].join("--");
}

/** What a cluster run would generate that the pack already has, and the arms whose branch git refuses. */
export async function clusterNameProblemsOf(experiment: Experiment, collection: CollectionView): Promise<string[]> {
  if (experiment.runs_on === "local") return [];

  const agent = stationAgentOf(collection, experiment);
  const generated = [clusterLineIdOf(experiment), ...(agent ? experiment.arms.map((arm) => clusterAgentIdOf(agent, arm)) : [])];
  const taken = new Set([...collection.lines.map((line) => line.id), ...collection.agents.map((each) => each.name)]);
  const clashes = [...new Set(generated)].filter((id) => taken.has(id)).map((id) => `${id} is already in the pack`);
  const refused = await Promise.all(experiment.arms.map(async (arm) => ((await refusesBranch(experiment, arm)) ? [`arm ${arm.model} gives a branch name git refuses`] : [])));

  return [...clashes, ...refused.flat()];
}

async function refusesBranch(experiment: Experiment, arm: Experiment["arms"][number]): Promise<boolean> {
  const branch = `experiments/${experiment.id}/version/task/${armKeyOf(arm)}/rep-1`;

  try {
    await run("git", ["check-ref-format", "--branch", branch]);

    return false;
  } catch (error) {
    // Only git's own refusal (exit status 1) counts; a git that cannot be started says nothing about the name.
    return (error as { code?: unknown }).code === 1;
  }
}

function stationAgentOf(collection: CollectionView, { line, station }: Experiment): string | undefined {
  const found = collection.lines.find((each) => each.id === line);
  const nodes = found?.nodes ?? [];

  return nodes.find((node) => node.id === station)?.agentDefinition;
}
