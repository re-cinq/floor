// The human gate series of GET /metrics over the runs in memory: what metrics-human-sql.ts selects, finished visits of human stations that were not cancelled.

import { countSeries, type MetricsScene } from "./memory-run-metrics.js";
import { histogramOf, secondsBetween } from "./memory-run-histograms.js";
import type { StoredVisit } from "./memory-open-visit.js";
import { runForVisit, runsById } from "./memory-run-state.js";
import { HUMAN_VERDICT_LABELS, HUMAN_WAIT_BOUNDS, HUMAN_WAIT_LABELS } from "./metrics-human-sql.js";
import type { CountSeries, HistogramSeries } from "./metrics-sql.js";

type HumanScene = Pick<MetricsScene, "runs" | "visits" | "stationKinds">;

interface AnsweredVisit {
  lineId: string;
  nodeId: string;
  outcome: string;
  seconds: number;
}

export function humanWaits(scene: HumanScene): HistogramSeries[] {
  const measurements = answeredHumanVisits(scene).map(({ lineId, nodeId, seconds }) => ({ labels: { line_id: lineId, node_id: nodeId }, seconds }));

  return histogramOf(measurements, HUMAN_WAIT_LABELS, HUMAN_WAIT_BOUNDS);
}

export function humanVerdicts(scene: HumanScene): CountSeries[] {
  const rows = answeredHumanVisits(scene).map(({ lineId, nodeId, outcome }) => ({ line_id: lineId, node_id: nodeId, outcome }));

  return countSeries(rows, HUMAN_VERDICT_LABELS);
}

function answeredHumanVisits({ runs, visits, stationKinds }: HumanScene): AnsweredVisit[] {
  const byId = runsById(runs);
  const humanVisits = visits.filter((visit) => stationKinds.get(visit.stationHash ?? "") === "human");

  return humanVisits.flatMap((visit) => {
    const answer = answerOf(visit);

    return answer ? [{ lineId: runForVisit(byId, visit).lineId, nodeId: visit.nodeId, ...answer }] : [];
  });
}

function answerOf(visit: StoredVisit): { outcome: string; seconds: number } | undefined {
  const { finishedAt } = visit;
  const outcome = visit.report?.outcome;

  return finishedAt && isAnswer(outcome) ? { outcome, seconds: secondsBetween(visit.openedAt, finishedAt) } : undefined;
}

function isAnswer(outcome: string | undefined): outcome is string {
  return outcome !== undefined && outcome !== "cancelled";
}
