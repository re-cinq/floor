// What the floor and the cluster hold of the one visit and its Agent, said as the facts of the model.
import type { Visit } from "@floor/store";
import { modelOutcome, producedItems, walkEventFacts } from "../agent-pods/walk-facts.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";
import { OPENED_AT, STEP_MS, type PodsWorld } from "./pods-world.js";

const MODEL_VISIT = { stationRun: ["one", "first", 1] };
const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

const stepOf = (moment: Date): number => Math.round((moment.getTime() - OPENED_AT) / STEP_MS);

const stateOf = ({ report }: Visit): string => (report ? VISIT_STATES[report.outcome]! : "open");

export async function podFacts(world: PodsWorld) {
  const { runs, events } = world.floor;
  const [run, visits] = await Promise.all([runs.get(world.runId), runs.visits(world.runId)]);
  const named = () => MODEL_VISIT;

  return {
    now: [world.now],
    run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: modelOutcome(run!.outcome) }]],
    visit: visits.map((visit) => [MODEL_VISIT, stateOf(visit)]),
    sweepTimes: visits.map((visit) => [MODEL_VISIT, stepOf(visit.openedAt), stepOf(visit.deadline!)]),
    ...(await walkEventFacts(events, visits, "one", named)),
    producedItem: producedItems(visits, named),
    ...refusedFacts("one", run!),
    ...stopFacts("one", run!),
    ...clusterFacts(world),
  };
}

const AGENT_THERE = { agentResource: [MODEL_VISIT], sweepAgentRemoved: [] };
const AGENT_GONE = { agentResource: [], sweepAgentRemoved: [MODEL_VISIT] };

function clusterFacts(world: PodsWorld) {
  const there = world.kube.find("agents", world.agentName) !== undefined;
  const { endedAtStep, endPosted, postsRefused, lateOutcome, restartLeft, settledReportLeft, reportedOnSettled } = world.seen();

  return {
    ...(there ? AGENT_THERE : AGENT_GONE),
    sweepAgentEnded: endedAtStep === null ? [] : [[MODEL_VISIT, endedAtStep]],
    sweepEndPosted: endPosted ? [MODEL_VISIT] : [],
    sweepPostRefused: Array.from({ length: postsRefused }, () => MODEL_VISIT),
    sweepLate: lateOutcome === null ? [] : [[MODEL_VISIT, modelOutcome(lateOutcome)]],
    settledReportLeft,
    reportedOnSettled: reportedOnSettled.map(([, outcome]) => [MODEL_VISIT, outcome]),
    sweepRestartLeft: restartLeft ? [true] : [],
  };
}
