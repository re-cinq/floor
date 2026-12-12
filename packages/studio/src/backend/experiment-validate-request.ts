import { experimentSchema, shaProblemsOf, validateExperiment, type CollectionShape, type Experiment } from "@re-cinq/floor-pipeline";
import type { ZodError } from "zod";
import type { Request } from "../protocol.js";
import type { CollectionView, NodeView } from "../view.js";
import type { Handler, StudioContext } from "./requests.js";

export type ExperimentValidateRequest = Extract<Request, { type: "experiment.validate" }>;

/** Answers the ways an experiment disagrees with the open collection or its subject repository; a body that is no experiment answers what is wrong with its shape. */
export const experimentValidateHandler: Handler<ExperimentValidateRequest> = {
  type: "experiment.validate",
  handle: async (context, { experiment }) => {
    const parsed = experimentSchema.safeParse(experiment);

    if (!parsed.success) return { problems: shapeProblemsOf(parsed.error) };

    return { problems: await problemsOf(context, parsed.data) };
  },
};

/** The ways a well-formed experiment disagrees with the open collection or its subject repository. */
export async function problemsOf(context: StudioContext, experiment: Experiment): Promise<string[]> {
  return [...validateExperiment(experiment, shapeOf(await context.readCollection())), ...shaProblemsOf(experiment)];
}

function shapeProblemsOf({ issues }: ZodError): string[] {
  return issues.map((issue) => `${issue.path.join(".") || "experiment"}: ${issue.message}`);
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

  return Object.fromEntries(stationNodes.map((node) => [node.id, { kind: node.kind, needs: node.needs.map(({ name, optional }) => ({ name, optional })) }]));
}
