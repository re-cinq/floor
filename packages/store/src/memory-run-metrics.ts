// The count quantities of GET /metrics over the runs in memory, as pure functions: what the queries of metrics-sql.ts count, in the same order (by code point, as collate "C" sorts).

import { ESCALATION_LABELS, FINISHED_LABELS, NO_STATION_KIND, STARTED_LABELS, type CountSeries, type MetricLabels, type OutcomeCount, type RunMetrics } from "./metrics-sql.js";
import { compareByLabels } from "./memory-collation.js";
import { isOverdue, type StoredVisit } from "./memory-open-visit.js";
import { runForVisit, runsById } from "./memory-run-state.js";
import type { StationRunRecord } from "./records.js";
import type { Run } from "./types.js";

export interface MetricsScene {
  runs: Run[];
  visits: StoredVisit[];
  /** The station kind each station hash names; a hash that is not here is a node with no station. */
  stationKinds: Map<string, string>;
  now: Date;
  /** Each visit's record trail by visit id. */
  trails: Map<string, StationRunRecord[]>;
}

type CountQuantities = Pick<RunMetrics, "openRuns" | "settledByOutcome" | "openVisits" | "overdueVisits" | "runsStarted" | "runsSettledByLine" | "visitsStarted" | "visitsFinished" | "visitRetries" | "visitModelEscalations">;

interface CountedVisit {
  lineId: string;
  nodeId: string;
  outcome: string | null;
  kind: string;
  repo: string;
  iteration: number;
  isFinished: boolean;
}

export function countQuantities(scene: MetricsScene): CountQuantities {
  const { runs, visits, now } = scene;
  const settledRuns = runs.filter((run) => run.outcome !== null);
  const counted = countedVisits(scene);

  return {
    openRuns: runs.filter((run) => run.finishedAt === null).length,
    settledByOutcome: settledByOutcome(settledRuns),
    openVisits: visits.filter((visit) => visit.report === null).length,
    overdueVisits: visits.filter((visit) => isOverdue(visit, now)).length,
    runsStarted: countSeries(runs.map((run) => ({ line_id: run.lineId, repo: repoLabel(run) })), ["line_id", "repo"]),
    runsSettledByLine: countSeries(settledRuns.map((run) => ({ line_id: run.lineId, outcome: run.outcome! })), ["line_id", "outcome"]),
    visitsStarted: countSeries(counted.map(visitLabels), STARTED_LABELS),
    visitsFinished: countSeries(counted.filter((visit) => visit.isFinished).map(visitLabels), FINISHED_LABELS),
    visitRetries: countSeries(counted.filter((visit) => visit.iteration > 1).map((visit) => ({ line_id: visit.lineId, node_id: visit.nodeId })), ["line_id", "node_id"]),
    visitModelEscalations: countSeries(escalations(scene), ESCALATION_LABELS),
  };
}

/** One row per `fallback` record: the visit's line and node, the model that failed and the one tried next. */
function escalations({ runs, visits, trails }: MetricsScene): MetricLabels[] {
  const byId = runsById(runs);

  return visits.flatMap((visit) =>
    (trails.get(visit.id) ?? [])
      .filter((record) => record.kind === "fallback")
      .map(({ body }) => {
        const { model, fallback } = body as { model: unknown; fallback: unknown };

        return { line_id: runForVisit(byId, visit).lineId, node_id: visit.nodeId, from_model: String(model), to_model: String(fallback) };
      }),
  );
}

function countedVisits({ runs, visits, stationKinds }: MetricsScene): CountedVisit[] {
  const byId = runsById(runs);

  return visits.map((visit) => countedVisit(runForVisit(byId, visit), visit, stationKinds));
}

function countedVisit(run: Run, visit: StoredVisit, stationKinds: Map<string, string>): CountedVisit {
  const outcome = visit.report?.outcome;

  return {
    lineId: run.lineId,
    nodeId: visit.nodeId,
    outcome: outcome ?? null,
    kind: stationKinds.get(visit.stationHash ?? "") ?? NO_STATION_KIND,
    repo: repoLabel(run),
    iteration: visit.iteration,
    isFinished: visit.finishedAt !== null && outcome !== undefined,
  };
}

/** A run with no repository counts under the empty label, as `coalesce(repo, '')` does. */
function repoLabel(run: Run): string {
  return run.repo ?? "";
}

function visitLabels(visit: CountedVisit): MetricLabels {
  return { line_id: visit.lineId, node_id: visit.nodeId, outcome: visit.outcome ?? "", kind: visit.kind, repo: visit.repo };
}

function settledByOutcome(settledRuns: Run[]): OutcomeCount[] {
  return countSeries(settledRuns.map((run) => ({ outcome: run.outcome! })), ["outcome"]).map(({ labels, count }) => ({ outcome: labels.outcome!, count }));
}

/** Rows grouped by the values of the named labels, the groups sorted label by label by code point. */
export function countSeries(rows: MetricLabels[], labelNames: string[]): CountSeries[] {
  const groups = new Map<string, CountSeries>();

  for (const row of rows) {
    const labels = Object.fromEntries(labelNames.map((name) => [name, row[name]!]));
    const key = JSON.stringify(labels);
    const group = groups.get(key) ?? { labels, count: 0 };

    group.count += 1;
    groups.set(key, group);
  }

  return [...groups.values()].sort((left, right) => compareByLabels(left.labels, right.labels, labelNames));
}
