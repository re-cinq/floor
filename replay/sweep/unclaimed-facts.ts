// What the floor holds of the run, its visit and the dispatch, said as the facts of the model.
import type { FloorEvent, Run, Visit } from "@floor/store";
import { modelOutcome } from "../agent-pods/walk-facts.js";

/** One step of the model: just past the queue wait of 30 minutes. */
const QUEUE_WAIT_MINUTES = 30;
const MS_PER_MINUTE = 60_000;
export const STEP_MS = QUEUE_WAIT_MINUTES * MS_PER_MINUTE + 1;
export const OPENED_AT = new Date("2026-01-01T00:00:00Z");

const VISIT_STATES: Record<string, string> = { success: "succeeded", failed: "failed" };

export type ModelVisit = Record<string, unknown>;

export interface Held {
  run: Run;
  visit: Visit;
  dispatch: FloorEvent;
  now: Date;
}

const stepOf = (moment: Date): number => Math.round((moment.getTime() - OPENED_AT.getTime()) / STEP_MS);

export function factsOf(modelVisit: ModelVisit, { run, visit, dispatch, now }: Held) {
  return {
    now: [stepOf(now)],
    run: [["one", run.lineId, run.outcome === null ? "open" : { settled: modelOutcome(run.outcome) }]],
    visit: [[modelVisit, visit.report ? VISIT_STATES[visit.report.outcome]! : "open"]],
    sweepTimes: [[modelVisit, stepOf(visit.openedAt), stepOf(visit.deadline!)]],
    ...sweeperFacts(modelVisit, visit, dispatch),
  };
}

function sweeperFacts(modelVisit: ModelVisit, visit: Visit, dispatch: FloorEvent) {
  const swept = visit.report?.error ? sweptAs(visit, dispatch) : undefined;
  // A dead-letter counts an attempt of its own, which is no failed launch.
  const failedBack = dispatch.attempts > (dispatch.deadAt ? 1 : 0);

  return {
    sweepError: swept ? [[modelVisit, swept]] : [],
    sweepFailedBack: failedBack ? [modelVisit] : [],
  };
}

// The sweeper fails a given-up visit with the last error of its dispatch.
function sweptAs({ report }: Visit, { lastError }: FloorEvent): string | undefined {
  const error = report?.error;
  const kind = error?.split(":")[0];

  return kind !== "unclaimed" && error === lastError ? "givenUp" : kind;
}
