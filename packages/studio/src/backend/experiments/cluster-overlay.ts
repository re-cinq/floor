import { enforce } from "@re-cinq/floor-assembly-lines";
import type { LineBody, LineEdge, NeedSpec, StationBody } from "@re-cinq/floor-contracts";
import type { CollectionOverlay, Experiment, OverlayAgent, Pipeline } from "@re-cinq/floor-pipeline";
import { clusterAgentIdOf, clusterLineIdOf } from "./cluster-names.js";

type Narrowed = Pick<CollectionOverlay, "agents" | "pipelines">;
type Arm = Experiment["arms"][number];

/** The one paragraph every agent copy ends its prompt with; the station version ignores it. */
export const CLUSTER_PUSH_PARAGRAPH = "When you are done, commit all your work and push it to the branch named in the need experiment_branch. Push nothing else.";

const BRANCH_NEED = "experiment_branch";
const DONE = "done";
const FAILED = "failed";
const SUCCESS = "success";

/** What a cluster cell applies for one arm: the experiment's one-node line and the arm's copy of the station's agent, and nothing else of the pack. `narrowed` is the pack's overlay narrowed to the experiment's line. */
export function clusterOverlayOf(narrowed: Narrowed, experiment: Experiment, arm: Arm, clusterId: string): Narrowed {
  const pipeline = narrowed.pipelines.find(({ line }) => line?.id === experiment.line);
  enforce(pipeline?.line, `the pack has no line ${experiment.line}`);
  const line = pipeline.line.body as unknown as LineBody;
  const node = line.nodes.find(({ id }) => id === experiment.station);
  const station = pipeline.stations.find(({ id }) => id === node?.station);
  enforce(node && station, `line ${experiment.line} has no station ${experiment.station}`);
  const body = station.body as unknown as StationBody;
  const agent = narrowed.agents.get(body.agentDefinition ?? "");
  enforce(agent, `station ${station.id} names no agent the pack defines`);
  const copyId = clusterAgentIdOf(body.agentDefinition ?? "", arm);

  return {
    agents: new Map([[copyId, { ...agent, settings: agentCopySettings(agent.settings, arm, clusterId) }]]),
    pipelines: [oneNodePipeline(pipeline, experiment, { node: node.id, station: station.id, body: { ...body, agentDefinition: copyId }, args: line.args })],
  };
}

function agentCopySettings(settings: OverlayAgent["settings"], { model, effort }: Arm, clusterId: string): OverlayAgent["settings"] {
  const prompt = `${(settings.prompt ?? "").trimEnd()}\n\n${CLUSTER_PUSH_PARAGRAPH}\n`;

  return { ...settings, model, tags: [`cluster:${clusterId}`], ...(effort ? { config: { ...settings.config, effort } } : {}), prompt };
}

interface Station {
  node: string;
  station: string;
  body: StationBody;
  args: LineBody["args"];
}

function oneNodePipeline(pipeline: Pipeline, experiment: Experiment, { node, station, body, args }: Station): Pipeline {
  const needs: NeedSpec[] = [...body.needs.map((need) => (need.kind === "git" && args[need.name].subject ? { ...need, access: "write" as const } : need)), { name: BRANCH_NEED, kind: "value" }];
  const lineArgs = Object.fromEntries([...body.needs.map(({ name }) => [name, args[name]]), [BRANCH_NEED, { kind: "value" }]]);
  const edges: LineEdge[] = body.outcomes.map((on) => ({ from: node, to: on === SUCCESS ? DONE : FAILED, on }));
  const failing = edges.some(({ to }) => to === FAILED);
  const lineBody: LineBody = {
    entry: node,
    exit: DONE,
    ...(failing ? { fail: FAILED } : {}),
    args: lineArgs,
    nodes: [{ id: node, station }, { id: DONE }, ...(failing ? [{ id: FAILED }] : [])],
    edges,
  };

  return {
    ...pipeline,
    line: { id: clusterLineIdOf(experiment), body: lineBody as unknown as Record<string, unknown> },
    stations: [{ id: station, body: { ...body, needs } as unknown as Record<string, unknown> }],
  };
}
