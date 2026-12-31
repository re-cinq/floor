// What the floor holds of the run, its visit and the dispatch, said as the facts of the model.
import type { FloorEvent, Run, Visit } from "@floor/store";

/** One step of the model: just past the queue wait of 30 minutes. */
const QUEUE_WAIT_MINUTES = 30;
const MS_PER_MINUTE = 60_000;
export const STEP_MS = QUEUE_WAIT_MINUTES * MS_PER_MINUTE + 1;
export const OPENED_AT = new Date("2026-01-01T00:00:00Z");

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
    run: [["one", run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]],
    visit: [[modelVisit, visit.report?.outcome ?? "open"]],
    visitDispatch: [[modelVisit, standingOf(dispatch)]],
    sweepTimes: [[modelVisit, stepOf(visit.openedAt), stepOf(visit.deadline!)]],
    ...sweeperFacts(modelVisit, visit, dispatch),
  };
}

function sweeperFacts(modelVisit: ModelVisit, { report }: Visit, { attempts, deadAt }: FloorEvent) {
  const error = report?.error;
  // A dead-letter counts an attempt of its own, which is no failed launch.
  const failedBack = attempts > (deadAt ? 1 : 0);

  return {
    sweepError: error ? [[modelVisit, error.split(":")[0]]] : [],
    sweepFailedBack: failedBack ? [modelVisit] : [],
  };
}

function standingOf({ deadAt, claimedAt }: FloorEvent): string {
  if (deadAt) return "dead";

  return claimedAt ? "claimed" : "queued";
}
