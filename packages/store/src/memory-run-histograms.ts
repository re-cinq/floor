// The histograms of GET /metrics over the runs and events in memory, as pure functions: the samples of metrics-sql.ts, bucketed into the same rows its query returns and folded by the same foldHistogramRows.

import type { FloorEvent } from "./events.js";
import { CLAIM_LATENCY_BOUNDS, CLAIM_WINDOW_MS, RUN_DURATION_BOUNDS, SETTLED_RUN_LABELS, VISIT_DURATION_BOUNDS, foldHistogramRows, type HistogramRow, type HistogramSeries, type MetricLabels } from "./metrics-sql.js";
import type { StoredVisit } from "./memory-open-visit.js";
import { compareByLabels } from "./memory-collation.js";
import { pipelineVersionOf } from "./pipeline-version.js";
import type { Run } from "./types.js";

export interface Measurement {
  labels: MetricLabels;
  seconds: number;
}

const MS_PER_SECOND = 1000;

const VISIT_LABELS = ["line_id", "node_id", "outcome"];

export function runDurations(runs: Run[]): HistogramSeries[] {
  const settled = runs.flatMap((run) => (run.finishedAt && run.outcome ? [{ labels: { line_id: run.lineId, pipeline_version: pipelineVersionOf(run.lineHash), outcome: run.outcome }, seconds: secondsBetween(run.createdAt, run.finishedAt) }] : []));

  return histogramOf(settled, SETTLED_RUN_LABELS, RUN_DURATION_BOUNDS);
}

export function visitDurations(runs: Run[], visits: StoredVisit[]): HistogramSeries[] {
  const lineIds = new Map(runs.map((run) => [run.id, run.lineId]));
  const finished = visits.flatMap((visit) => {
    const lineId = lineIds.get(visit.runId);
    const outcome = visit.report?.outcome;

    return lineId !== undefined && visit.finishedAt && outcome !== undefined ? [{ labels: { line_id: lineId, node_id: visit.nodeId, outcome }, seconds: secondsBetween(visit.openedAt, visit.finishedAt) }] : [];
  });

  return histogramOf(finished, VISIT_LABELS, VISIT_DURATION_BOUNDS);
}

export function claimLatencies(events: FloorEvent[], now: Date): HistogramSeries[] {
  const since = now.getTime() - CLAIM_WINDOW_MS;
  const acked = events.flatMap((event) => (event.claimedAt && event.ackedAt && event.claimedAt.getTime() > since ? [{ labels: {}, seconds: secondsBetween(event.availableAt, event.claimedAt) }] : []));

  return histogramOf(acked, [], CLAIM_LATENCY_BOUNDS);
}

export function secondsBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / MS_PER_SECOND;
}

export function histogramOf(measurements: Measurement[], labelNames: string[], bounds: number[]): HistogramSeries[] {
  const rows = new Map<string, MeasurementRow>();

  for (const { labels, seconds } of measurements) {
    const bucket = bucketOf(seconds, bounds);
    const key = JSON.stringify([labels, bucket]);
    const row = rows.get(key) ?? { labels, bucket, count: 0, sum: 0 };

    row.count += 1;
    row.sum += seconds;
    rows.set(key, row);
  }

  const ordered = [...rows.values()].sort((left, right) => compareByLabels(left.labels, right.labels, labelNames) || left.bucket - right.bucket);

  return foldHistogramRows(ordered.map(histogramRowOf), labelNames, bounds);
}

/** The index of the first bound at or above the value, the number of bounds for one above them all. */
function bucketOf(seconds: number, bounds: number[]): number {
  return bounds.filter((bound) => bound < seconds).length;
}

interface MeasurementRow {
  labels: MetricLabels;
  bucket: number;
  count: number;
  sum: number;
}

function histogramRowOf({ labels, bucket, count, sum }: MeasurementRow): HistogramRow {
  return { ...labels, bucket, count: String(count), sum };
}
