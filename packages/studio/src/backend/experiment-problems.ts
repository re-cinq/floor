import { Refusal } from "@re-cinq/floor-assembly-lines";
import { experimentSchema, shaProblemsOf, validateExperiment, type CollectionShape, type Experiment } from "@re-cinq/floor-pipeline";
import type { ZodError } from "zod";
import type { CollectionView, NodeView } from "../view.js";
import { modelRowOf } from "../model-row.js";
import { cliStatesOf } from "./host-cli.js";
import type { StudioContext } from "./requests.js";

/** The ways a well-formed experiment disagrees with the open collection or its subject repository. */
export async function problemsOf(context: StudioContext, experiment: Experiment): Promise<string[]> {
  return [...validateExperiment(experiment, shapeOf(await context.readCollection())), ...shaProblemsOf(experiment), ...judgeProblemsOf(context, experiment)];
}

function judgeProblemsOf(context: StudioContext, { judge }: Experiment): string[] {
  if (!judge) return [];

  const { unavailable } = modelRowOf({ model: judge.model, sources: [] }, cliStatesOf(context));

  return unavailable ? [`the judge ${judge.model} cannot run here: ${unavailable}`] : [];
}

export function shapeProblemsOf({ issues }: ZodError): string[] {
  return issues.map((issue) => `${issue.path.join(".") || "experiment"}: ${issue.message}`);
}

/** The experiment a value describes; a value that is no experiment is refused with its `path: message` lines. */
export function parsedExperiment(value: unknown): Experiment {
  const parsed = experimentSchema.safeParse(value);

  if (!parsed.success) throw new Refusal(shapeProblemsOf(parsed.error).join("; "));

  return parsed.data;
}

/** The stations of each line's nodes, by node id. */
function shapeOf(view: CollectionView): CollectionShape {
  return Object.fromEntries(
    view.lines.map((line) => [
      line.id,
      stationsOf(line.nodes),
    ]),
  ) as CollectionShape;
}

function stationsOf(nodes: NodeView[]) {
  const stationNodes = nodes.filter((node) => node.kind);

  return Object.fromEntries(stationNodes.map((node) => [node.id, { kind: node.kind, outcomes: node.outcomes, needs: node.needs.map(({ name, optional }) => ({ name, optional })) }]));
}
