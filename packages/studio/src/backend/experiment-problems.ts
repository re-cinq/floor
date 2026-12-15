import { Refusal } from "@re-cinq/floor-assembly-lines";
import { experimentSchema, shaProblemsOf, validateExperiment, type CollectionShape, type Experiment } from "@re-cinq/floor-pipeline";
import type { ZodError } from "zod";
import type { CollectionView, NodeView } from "../view.js";
import { modelRowOf } from "../model-row.js";
import { cliStatesOf } from "./host-cli.js";
import { clusterNameProblemsOf } from "./experiments/cluster-names.js";
import { floorsOf } from "./floors-file.js";
import type { StudioContext } from "./requests.js";

/** The ways a well-formed experiment disagrees with the open collection or its subject repository. */
export async function problemsOf(context: StudioContext, experiment: Experiment): Promise<string[]> {
  const { runs_on: runsOn, subject } = experiment;
  const remote = runsOn !== "local" && isRemoteRepo(subject.repo);
  const collection = await context.readCollection();

  return [
    ...validateExperiment(experiment, shapeOf(collection)),
    ...(await clusterNameProblemsOf(experiment, collection)),
    ...clusterProblemsOf(experiment),
    ...(remote ? [] : shaProblemsOf(experiment)),
    ...(runsOn === "local" ? judgeProblemsOf(context, experiment) : []),
  ];
}

const REMOTE_REPO = /^(https:\/\/|ssh:\/\/|git@)/;

/** Whether a cluster can clone the repository: a remote URL, never a local path or anything git would read as an option. */
export function isRemoteRepo(repo: string): boolean {
  return REMOTE_REPO.test(repo);
}

/** What keeps an experiment from running on its cluster: a floor Studio does not know, or a repository a cluster cannot clone. */
function clusterProblemsOf({ runs_on: runsOn, subject }: Experiment): string[] {
  if (runsOn === "local") return [];

  const floorProblem = floorsOf().some(({ name }) => name === runsOn.floor) ? [] : [`floor ${runsOn.floor} is not in floors.json`];
  const repoProblem = isRemoteRepo(subject.repo) ? [] : [`${subject.repo} is a local path: a cluster needs a repository it can clone`];

  return [...floorProblem, ...repoProblem];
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
