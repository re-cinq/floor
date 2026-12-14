import { resolve } from "node:path";
import { armKeyOf } from "@re-cinq/floor-pipeline";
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

const STUDIO = "studio";

/** The branch the cell's agent pushes its work to. */
export function cellBranchOf({ experiment, version, task, arm, replicate }: PlannedCell): string {
  return `experiments/${experiment.id}/${version}/${task.id}/${armKeyOf(arm)}/rep-${replicate}`;
}

/** Starts a cell of a cluster experiment on its floor. A start the floor refuses, or a floor nobody reaches, gives an `error` cell rather than a refusal, so the experiment goes on. */
export async function startClusterCellOf(context: StudioContext, cell: PlannedCell): Promise<StartedClusterCell> {
  const { runs_on: runsOn } = cell.experiment;

  if (runsOn === "local") throw new Error(`${cell.name} does not run on a cluster`);
  const start = await clusterStartOf(context, cell, runsOn);

  try {
    const started = await startClusterCell(start);

    return { ...started, stored: started.stored.then(async (result) => {
      if (result) await pushed(context, cell, result);

      return result;
    }) };
  } catch (cause) {
    const reason = `floor ${runsOn.floor} did not start ${cell.name}: ${cause instanceof Error ? cause.message : String(cause)}`;
    const result = writeClusterError(start, reason);

    return { run: "", cancel: async () => undefined, stored: pushed(context, cell, result).then(() => result) };
  }
}

async function pushed(context: StudioContext, { experiment }: PlannedCell, result: CellResult): Promise<void> {
  await pushScoredCell(context, experiment.id, result);
}

async function clusterStartOf(context: StudioContext, cell: PlannedCell, runsOn: { floor: string; cluster: string }): Promise<ClusterCellStart> {
  const { experiment, task, arm } = cell;
  const narrowed = await startableOverlayFor({ collectionDir: context.collectionDir, lineId: experiment.line, hostKeys: context.hostKeys, env: context.runEnv });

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
