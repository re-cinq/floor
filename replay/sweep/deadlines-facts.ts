// What the floor holds of the run, its visit, the deadline and the dispatch, said as the facts of the model.
import type { Visit } from "@floor/store";
import { modelOutcome, producedItems, walkEventFacts } from "../agent-pods/walk-facts.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";
import { OPENED_AT, STEP_MS, type DeadlinesWorld } from "./deadlines-world.js";

const MODEL_VISIT = { stationRun: ["one", "first", 1] };
const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

const stepOf = (moment: Date): number => Math.round((moment.getTime() - OPENED_AT) / STEP_MS);

const stateOf = ({ report }: Visit): string => (report ? VISIT_STATES[report.outcome]! : "open");

const errorsOf = (visits: Visit[]) => visits.flatMap(({ report }) => (report?.error === "timeout" ? [[MODEL_VISIT, "timeout"]] : []));

export async function deadlineFacts(world: DeadlinesWorld) {
  const { runs, events, records } = world.floor;
  const [run, visits, fallback] = await Promise.all([runs.get(world.runId), runs.visits(world.runId), records.latest(world.visitId, "fallback")]);
  const named = () => MODEL_VISIT;
  const late = world.late.facts();

  return {
    now: [world.now],
    run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: modelOutcome(run!.outcome) }]],
    visit: visits.map((visit) => [MODEL_VISIT, stateOf(visit)]),
    sweepTimes: visits.map((visit) => [MODEL_VISIT, stepOf(visit.openedAt), stepOf(visit.deadline!)]),
    recordOf: fallback ? [[MODEL_VISIT, "fallback"]] : [],
    sweepError: errorsOf(visits),
    sweepLate: world.sweptLate === null ? [] : [[MODEL_VISIT, modelOutcome(world.sweptLate)]],
    ...(await walkEventFacts(events, visits, "one", named)),
    producedItem: producedItems(visits, named),
    ...refusedFacts("one", run!),
    ...stopFacts("one", run!),
    settledReportLeft: late.settledReportLeft,
    reportedOnSettled: late.reportedOnSettled.map(([, outcome]) => [MODEL_VISIT, outcome]),
  };
}
