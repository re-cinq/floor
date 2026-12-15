// The numbers behind GET /metrics (website/src/content/docs/reference/metrics.md): every one a query over the stored rows, read at most once a minute per api pod, never a per-process counter. A histogram is `count(*) where seconds <= bound` per bucket, cumulative for as long as the rows stay.

import { costSeries, missingCostByLine, type CostSeriesRow, type MissingCostCount } from "./costs.js";
import { pipelineVersionSql } from "./pipeline-version.js";
import { HUMAN_VERDICT_LABELS, HUMAN_VERDICTS, HUMAN_WAIT_BOUNDS, HUMAN_WAIT_LABELS, HUMAN_WAITS, STATION_KIND_BY_HASH } from "./metrics-human-sql.js";
import { PARK_LABELS, PARKS } from "./metrics-parks-sql.js";
import type { Queryable } from "./rows.js";

export type MetricLabels = Record<string, string>;

export interface HistogramBucket {
  upTo: number;
  count: number;
}

/** One labelled histogram: cumulative bucket counts, the sum of what was measured and how many were measured. */
export interface HistogramSeries {
  labels: MetricLabels;
  buckets: HistogramBucket[];
  sum: number;
  count: number;
}

export interface CountSeries {
  labels: MetricLabels;
  count: number;
}

export interface OutcomeCount {
  outcome: string;
  count: number;
}

export interface RunMetrics {
  openRuns: number;
  settledByOutcome: OutcomeCount[];
  openVisits: number;
  overdueVisits: number;
  runsStarted: CountSeries[];
  runsSettledByLine: CountSeries[];
  visitsStarted: CountSeries[];
  visitsFinished: CountSeries[];
  runDurations: HistogramSeries[];
  visitDurations: HistogramSeries[];
  visitRetries: CountSeries[];
  loopBacks: CountSeries[];
  loopLimitHits: CountSeries[];
  visitModelEscalations: CountSeries[];
  humanWaits: HistogramSeries[];
  humanVerdicts: CountSeries[];
  parks: CountSeries[];
  claimLatencies: HistogramSeries[];
  costs: CostSeriesRow[];
  missingCost: MissingCostCount[];
}

/** Bucket bounds that double from `first`: a minute to about two hours for a run, ten seconds to about forty minutes for a visit. */
export function doublingBounds(first: number, steps: number): number[] {
  return [...Array(steps).keys()].map((step) => first * 2 ** step);
}

const RUN_BUCKETS = 8;
const SHORTEST_VISIT_SECONDS = 10;
const VISIT_BUCKETS = 9;
const QUICKEST_CLAIM_SECONDS = 0.1;
const CLAIM_BUCKETS = 10;

const MINUTE_SECONDS = 60;

export const RUN_DURATION_BOUNDS = doublingBounds(MINUTE_SECONDS, RUN_BUCKETS);
export const VISIT_DURATION_BOUNDS = doublingBounds(SHORTEST_VISIT_SECONDS, VISIT_BUCKETS);
export const CLAIM_LATENCY_BOUNDS = doublingBounds(QUICKEST_CLAIM_SECONDS, CLAIM_BUCKETS);

/** The claim-latency histogram covers events claimed within this window, so a scrape reads an index range, not the table. */
export const CLAIM_WINDOW_MS = 3_600_000;

export async function runMetricsSnapshot(client: Queryable, now: Date): Promise<RunMetrics> {
  const [counts, series] = await Promise.all([countSnapshot(client, now), seriesSnapshot(client, now)]);

  return { ...counts, ...series };
}

type CountSnapshot = Pick<RunMetrics, "openRuns" | "settledByOutcome" | "openVisits" | "overdueVisits">;

async function countSnapshot(client: Queryable, now: Date): Promise<CountSnapshot> {
  const [openRuns, settledByOutcome, openVisits, overdueVisits] = await Promise.all([
    countOf(client, `select count(*) as count from assembly_runs where finished_at is null`),
    settledRunCounts(client),
    countOf(client, `select count(*) as count from station_runs where report is null`),
    countOf(client, `select count(*) as count from station_runs where report is null and deadline < $1`, [now]),
  ]);

  return { openRuns, settledByOutcome, openVisits, overdueVisits };
}

type SeriesSnapshot = Omit<RunMetrics, keyof CountSnapshot>;

async function seriesSnapshot(client: Queryable, now: Date): Promise<SeriesSnapshot> {
  const [runsStarted, runsSettledByLine, visitsStarted, visitsFinished, runDurations, visitDurations, visitRetries, loopBacks, loopLimitHits, visitModelEscalations, humanWaits, humanVerdicts, parks, claimLatencies, costs, missingCost] = await Promise.all([
    countSeries(client, `select line_id, coalesce(repo, '') as repo, count(*)::text as count from assembly_runs group by line_id, repo order by line_id collate "C", repo collate "C"`, ["line_id", "repo"]),
    countSeries(client, `select ${SETTLED_RUN_LABELS.join(", ")}, count(*)::text as count from (select line_id, ${pipelineVersionSql("line_hash")}, outcome from assembly_runs where outcome is not null) settled group by ${SETTLED_RUN_LABELS.join(", ")} order by ${byCodePoint(SETTLED_RUN_LABELS)}`, SETTLED_RUN_LABELS),
    countSeries(client, visitCounts(STARTED_LABELS, ""), STARTED_LABELS),
    countSeries(client, visitCounts(FINISHED_LABELS, "where sr.finished_at is not null and sr.outcome is not null"), FINISHED_LABELS),
    histogram(client, SETTLED_RUNS, SETTLED_RUN_LABELS, RUN_DURATION_BOUNDS),
    histogram(client, FINISHED_VISITS, ["line_id", "node_id", "outcome"], VISIT_DURATION_BOUNDS),
    countSeries(client, REVISITS, ["line_id", "node_id"]),
    countSeries(client, LOOP_BACKS, LOOP_BACK_LABELS),
    countSeries(client, LOOP_LIMIT_HITS, LOOP_LIMIT_LABELS),
    countSeries(client, MODEL_ESCALATIONS, ESCALATION_LABELS),
    histogram(client, HUMAN_WAITS, HUMAN_WAIT_LABELS, HUMAN_WAIT_BOUNDS),
    countSeries(client, HUMAN_VERDICTS, HUMAN_VERDICT_LABELS),
    countSeries(client, PARKS, PARK_LABELS),
    histogram(client, { sql: ACKED_EVENTS, params: [new Date(now.getTime() - CLAIM_WINDOW_MS)] }, [], CLAIM_LATENCY_BOUNDS),
    costSeries(client),
    missingCostByLine(client),
  ]);

  return { runsStarted, runsSettledByLine, visitsStarted, visitsFinished, runDurations, visitDurations, visitRetries, loopBacks, loopLimitHits, visitModelEscalations, humanWaits, humanVerdicts, parks, claimLatencies, costs, missingCost };
}

/** Settled runs are told apart by line, the version of the line they started under, and outcome. */
export const SETTLED_RUN_LABELS = ["line_id", "pipeline_version", "outcome"];

const SETTLED_RUNS = `select line_id, ${pipelineVersionSql("line_hash")}, outcome, extract(epoch from finished_at - created_at)::float8 as seconds
  from assembly_runs where finished_at is not null and outcome is not null`;

const FINISHED_VISITS = `select ar.line_id, sr.node_id, sr.outcome, extract(epoch from sr.finished_at - sr.opened_at)::float8 as seconds
  from station_runs sr join assembly_runs ar on ar.id = sr.assembly_run_id
  where sr.finished_at is not null and sr.outcome is not null`;

export const STARTED_LABELS = ["line_id", "node_id", "kind", "repo"];
export const FINISHED_LABELS = ["line_id", "node_id", "outcome", "kind", "repo"];
/** The kind a visit counts under when its node has no station definition. */
export const NO_STATION_KIND = "none";

/** Visits counted by line, station, the station's kind (agent, service, human) and the run's repository: what a board needs to show work by kind and by repository. A node with no station definition (a marker) counts as kind `none`. Stations whose bodies are identical share a hash, so the definitions are taken once per hash, or each would count the visit again. */
function visitCounts(labelNames: string[], where: string): string {
  return `select ${labelNames.join(", ")}, count(*)::text as count from (
      select ar.line_id, sr.node_id, sr.outcome, coalesce(d.kind, '${NO_STATION_KIND}') as kind, coalesce(ar.repo, '') as repo
      from station_runs sr
      join assembly_runs ar on ar.id = sr.assembly_run_id
      left join ${STATION_KIND_BY_HASH} on d.hash = sr.station_hash
      ${where}
    ) visits
    group by ${labelNames.join(", ")} order by ${byCodePoint(labelNames)}`;
}

/** An ORDER BY list that sorts the named columns by code point, the order the memory store sorts label values in. */
function byCodePoint(columns: string[]): string {
  return columns.map((column) => `${column} collate "C"`).join(", ");
}

/** Visits that were a revisit of their node: the loop went round again. */
const REVISITS = `select ar.line_id, sr.node_id, count(*)::text as count
  from station_runs sr join assembly_runs ar on ar.id = sr.assembly_run_id
  where sr.iteration > 1 group by ar.line_id, sr.node_id order by ar.line_id collate "C", sr.node_id collate "C"`;

export const LOOP_BACK_LABELS = ["line_id", "from_node_id", "to_node_id"];
export const LOOP_LIMIT_LABELS = ["line_id", "node_id"];

/** Reported revisits by the node the loop came from: the visit of the same run with the latest finish at or before this one opened. Cancelled visits are left out as revisits. */
const LOOP_BACKS = `select line_id, from_node_id, to_node_id, count(*)::text as count from (
    select ar.line_id, sr.node_id as to_node_id, (
      select prev.node_id from station_runs prev
      where prev.assembly_run_id = sr.assembly_run_id and prev.station_run_id <> sr.station_run_id and prev.finished_at <= sr.opened_at
      order by prev.finished_at desc, prev.opened_at desc, prev.station_run_id desc limit 1
    ) as from_node_id
    from station_runs sr join assembly_runs ar on ar.id = sr.assembly_run_id
    where sr.iteration > 1 and sr.outcome is not null and sr.outcome <> 'cancelled'
  ) loops
  where from_node_id is not null
  group by line_id, from_node_id, to_node_id order by ${byCodePoint(LOOP_BACK_LABELS)}`;

/** Runs that settled as iteration_max, by the node of their last finished visit. */
const LOOP_LIMIT_HITS = `select line_id, node_id, count(*)::text as count from (
    select ar.line_id, (
      select last.node_id from station_runs last
      where last.assembly_run_id = ar.id and last.finished_at is not null
      order by last.finished_at desc, last.opened_at desc, last.station_run_id desc limit 1
    ) as node_id
    from assembly_runs ar where ar.outcome = 'iteration_max'
  ) hits
  where node_id is not null
  group by line_id, node_id order by ${byCodePoint(LOOP_LIMIT_LABELS)}`;

export const ESCALATION_LABELS = ["line_id", "node_id", "from_model", "to_model"];

/** Visits retried on their fallback model: one `fallback` record each, naming the model that failed and the one tried next. */
const MODEL_ESCALATIONS = `select line_id, node_id, from_model, to_model, count(*)::text as count from (
    select ar.line_id, sr.node_id, r.body->>'model' as from_model, r.body->>'fallback' as to_model
    from station_run_records r
    join station_runs sr on sr.station_run_id = r.station_run_id
    join assembly_runs ar on ar.id = sr.assembly_run_id
    where r.kind = 'fallback'
  ) escalations
  group by line_id, node_id, from_model, to_model order by ${byCodePoint(ESCALATION_LABELS)}`;

const ACKED_EVENTS = `select extract(epoch from claimed_at - not_before)::float8 as seconds
  from events where acked_at is not null and claimed_at is not null and claimed_at > $3`;

async function settledRunCounts(client: Queryable): Promise<OutcomeCount[]> {
  const { rows } = await client.query<{ outcome: string; count: string }>(
    `select outcome, count(*) as count from assembly_runs where outcome is not null group by outcome order by outcome collate "C"`,
  );

  return rows.map((row) => ({ outcome: row.outcome, count: Number(row.count) }));
}

async function countOf(client: Queryable, countSql: string, values: unknown[] = []): Promise<number> {
  const { rows } = await client.query<{ count: string }>(countSql, values);

  return Number(rows[0]!.count);
}

type CountRow = Record<string, string> & { count: string };

async function countSeries(client: Queryable, countSql: string, labelNames: string[]): Promise<CountSeries[]> {
  const { rows } = await client.query<CountRow>(countSql);

  return rows.map((row) => ({ labels: labelsOf(row, labelNames), count: Number(row.count) }));
}

/** How many of one label tuple's rows fell in one bucket: the bucket is the index of the first bound at or above the value, the number of bounds for one above them all. */
export interface HistogramRow extends Record<string, string | number> {
  bucket: number;
  count: string;
  sum: number;
}

/** A sample's select, with the parameters it binds after the histogram's own two. */
export interface SampleQuery {
  sql: string;
  params: unknown[];
}

// One pass over the sample: each row's bucket comes from width_bucket over the negated bounds in reverse, which counts the bounds at or above the value, so `seconds <= bound` holds as Prometheus's `le` means it. Joining every row to every bound made a scrape read the sample once per bound.
export async function histogram(client: Queryable, sample: string | SampleQuery, labelNames: string[], bounds: number[]): Promise<HistogramSeries[]> {
  const { sql, params } = typeof sample === "string" ? { sql: sample, params: [] } : sample;
  const labels = labelNames.length ? `${labelNames.join(", ")},` : "";
  const grouping = labelNames.length ? `${labelNames.join(", ")}, bucket` : "bucket";
  const ordering = [byCodePoint(labelNames), "bucket"].filter(Boolean).join(", ");
  const { rows } = await client.query<HistogramRow>(
    `with sample as (${sql})
     select ${labels} ($1::int - width_bucket(-seconds, $2::float8[])) as bucket, count(*)::text as count, sum(seconds)::float8 as sum
       from sample
      group by ${grouping} order by ${ordering}`,
    [bounds.length, bounds.map((bound) => -bound).reverse(), ...params],
  );

  return foldHistogramRows(rows, labelNames, bounds);
}

/** Adds the bucket rows of each label tuple up into Prometheus's cumulative buckets, tuples in row order. */
export function foldHistogramRows(rows: HistogramRow[], labelNames: string[], bounds: number[]): HistogramSeries[] {
  const series = new Map<string, HistogramSeries>();

  for (const row of rows) {
    const labels = labelsOf(row, labelNames);
    const key = JSON.stringify(labels);
    const current = series.get(key) ?? emptySeries(labels, bounds);

    addRow(current, row);
    series.set(key, current);
  }

  return [...series.values()];
}

function emptySeries(labels: MetricLabels, bounds: number[]): HistogramSeries {
  return { labels, buckets: bounds.map((upTo) => ({ upTo, count: 0 })), sum: 0, count: 0 };
}

function addRow(series: HistogramSeries, row: HistogramRow): void {
  const measured = Number(row.count);
  const { buckets } = series;

  for (const bucket of buckets.slice(Number(row.bucket))) bucket.count += measured;
  series.sum += Number(row.sum);
  series.count += measured;
}

function labelsOf(row: Record<string, unknown>, labelNames: string[]): MetricLabels {
  return Object.fromEntries(labelNames.map((name) => [name, String(row[name])]));
}
