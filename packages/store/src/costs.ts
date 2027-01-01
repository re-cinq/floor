// Cost rollups (docs/assembly_run_storage.md, "Costs"): sums over station_run_records' llm_call rows, grouped in SQL, never in JavaScript.
import type { Pool, PoolClient } from "pg";
import { STATION_OF_VISIT } from "./costs-station-sql.js";
import { pipelineVersionSql } from "./pipeline-version.js";
import { addCondition, addRepoCondition, type Queryable } from "./rows.js";

export interface CostsFilter {
  /** One assembly run: what one review cost, say. */
  runId?: string;
  repo?: string;
  lineId?: string;
  station?: string;
  since?: Date;
  until?: Date;
}

/** `model` is the model that did the work: the one an agent was given, and any it called on the side, each with what it read, wrote and cost. `billing_mode` is the credential the agent ran on: `api_key`, `subscription`, or `unknown` when its transcript did not say. */
export type CostsGroupBy = "day" | "line" | "station" | "model" | "run" | "billing_mode";

export interface CostsRow {
  key: string | null;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  /** Grouped by model, a visit is counted under each model it called. */
  visits: number;
  visitsMissingCost: number;
  /** The models that counted tokens in these visits and had no price stated, so their part is not in the cost. */
  unpriced: string[];
}

export interface CostsStoreDeps {
  connection: Pool | PoolClient;
}

/** What the cost rollups read through: the Postgres ledger sums in SQL, the in-memory one folds the runs' records. */
export interface CostLedger {
  summary(filter: CostsFilter, groupBy: CostsGroupBy): Promise<CostsRow[]>;
  /** What one run cost, or null when nothing was counted for it. */
  ofRun(runId: string): Promise<CostsRow | null>;
}

export class CostsStore implements CostLedger {
  constructor(private readonly deps: CostsStoreDeps) {}

  async summary(filter: CostsFilter, groupBy: CostsGroupBy): Promise<CostsRow[]> {
    const { where, values } = whereClauseFor(filter);
    const { rows } = await this.deps.connection.query(summarySql(where, groupBy), values);

    return rows.map(toCostsRow);
  }

  async ofRun(runId: string): Promise<CostsRow | null> {
    return costOfRun(await this.summary({ runId }, "run"));
  }
}

/** The row of a summary grouped by run that counted something, or null: a run whose visits called no model has a row of zeros, which is no cost. */
export function costOfRun(rowsByRun: CostsRow[]): CostsRow | null {
  return rowsByRun.find(wasCounted) ?? null;
}

function wasCounted(row: CostsRow): boolean {
  return row.costUsd > 0 || row.tokensIn > 0 || row.tokensOut > 0 || row.unpriced.length > 0;
}

// Read from the `scoped` CTE (`sc`) and the totals (`lt`), the joined tables' aliases being out of scope by the time `visits` selects. A visit that names no models did its work with the one its definition gave it.
const GROUP_KEY_EXPR: Record<CostsGroupBy, string> = {
  day: "to_char(date_trunc('day', sc.opened_at), 'YYYY-MM-DD')",
  line: "sc.line_id",
  station: "sc.station_id",
  model: "coalesce(lt.model, sc.input->'agentSettings'->>'model')",
  run: "sc.run_id::text",
  billing_mode: "coalesce(bm.billing_mode, 'unknown')",
};

function whereClauseFor(filter: CostsFilter): { where: string; values: unknown[] } {
  const conditions: string[] = [];
  const values: unknown[] = [];

  addCondition(conditions, values, "ar.id = $%", filter.runId);
  addRepoCondition(conditions, values, "ar.repo", filter.repo);
  addCondition(conditions, values, "ar.line_id = $%", filter.lineId);
  addCondition(conditions, values, "d.id = $%", filter.station);
  addCondition(conditions, values, "sr.opened_at >= $%", filter.since);
  addCondition(conditions, values, "sr.opened_at < $%", filter.until);

  return { where: conditions.length > 0 ? `where ${conditions.join(" and ")}` : "", values };
}

/** Narrows a records CTE to the visits the filter kept; unfiltered rollups pass nothing. */
const IN_SCOPE = "and station_run_id in (select station_run_id from scoped)";

/** One row a visit. */
function byVisit(scope: string): string {
  return `
  totals as (
    select
      station_run_id,
      null::text as model,
      sum((body->>'costUsd')::numeric) filter (where body->>'costUsd' is not null) as cost_usd,
      sum(${tokensIn("body->'usage'")}) as tokens_in,
      sum(${tokensOut("body->'usage'")}) as tokens_out,
      sum(${tokensCacheRead("body->'usage'")}) as tokens_cache_read
    from station_run_records
    where kind = 'llm_call' ${scope}
    group by station_run_id
  )
`;
}

// A record's models are taken one by one only when they account for its cost: where the record has a cost and no model has one, the cost is the record's, and splitting it would lose it. The in-memory twin is namesModels in llm-call.ts.
const NAMES_MODELS = `jsonb_typeof(body->'models') = 'object' and body->'models' <> '{}'::jsonb
      and (body->>'costUsd' is null or jsonb_path_exists(body->'models', '$.*.cost_usd'))`;

/** One row a visit and a model it called. A record that names no models is one row, its model left for the visit's definition to name. */
function byModel(scope: string): string {
  return `
  totals as (
    select station_run_id, counted.key as model, (counted.value->>'cost_usd')::numeric as cost_usd,
      ${tokensIn("counted.value")} as tokens_in, ${tokensOut("counted.value")} as tokens_out, ${tokensCacheRead("counted.value")} as tokens_cache_read
    from station_run_records, jsonb_each(body->'models') as counted
    where kind = 'llm_call' and ${NAMES_MODELS} ${scope}
    union all
    select station_run_id, null::text, (body->>'costUsd')::numeric,
      ${tokensIn("body->'usage'")}, ${tokensOut("body->'usage'")}, ${tokensCacheRead("body->'usage'")}
    from station_run_records
    where kind = 'llm_call' and not coalesce(${NAMES_MODELS}, false) ${scope}
  )
`;
}

/** A millionth of a dollar. An agent reports its cost as a fraction a machine cannot write exactly, and a sum of those ends in noise. */
export const COST_DECIMALS = 6;

const MISSING_COST = "agent_definition_hash is not null and report is not null and cost_usd is null";

function summarySql(where: string, groupBy: CostsGroupBy): string {
  return `
    with ${scopedSql(where)}, ${groupBy === "model" ? byModel(IN_SCOPE) : byVisit(IN_SCOPE)}, ${unpricedOf(IN_SCOPE)}, ${billingOf(IN_SCOPE)},
    visits as (
      select ${GROUP_KEY_EXPR[groupBy]} as key, sc.station_run_id, sc.agent_definition_hash, sc.report, lt.cost_usd, lt.tokens_in, lt.tokens_out
      from scoped sc
      left join totals lt on lt.station_run_id = sc.station_run_id
      ${groupBy === "billing_mode" ? "left join billing bm on bm.station_run_id = sc.station_run_id" : ""}
    )
    select
      key,
      round(coalesce(sum(cost_usd), 0), ${COST_DECIMALS}) as cost_usd,
      coalesce(sum(tokens_in), 0) as tokens_in,
      coalesce(sum(tokens_out), 0) as tokens_out,
      count(distinct station_run_id) as visits,
      count(distinct station_run_id) filter (where ${MISSING_COST}) as visits_missing_cost,
      array(
        select distinct unpriced.model collate "C" from unpriced join visits grouped using (station_run_id)
        where grouped.key is not distinct from visits.key order by 1
      ) as unpriced
    from visits
    group by key
    order by key collate "C"
  `;
}

function scopedSql(where: string): string {
  return `
    scoped as (
      select sr.station_run_id, sr.opened_at, sr.input, sr.agent_definition_hash, sr.report, ar.id as run_id, ar.line_id, d.id as station_id
      from station_runs sr
      join assembly_runs ar on ar.id = sr.assembly_run_id
      ${STATION_OF_VISIT}
      ${where}
    )`;
}

// Claude Code says on its init line which credential it found: `none` is the subscription token, anything else a key. Gemini's says nothing, and its visits stay unknown.
function billingOf(scope: string): string {
  return `
  billing as (
    select distinct on (station_run_id) station_run_id,
      case when body->>'apiKeySource' = 'none' then 'subscription' else 'api_key' end as billing_mode
    from station_run_records
    where kind = 'turn' and body->>'type' = 'system' and body->>'subtype' = 'init' and body ? 'apiKeySource' ${scope}
    order by station_run_id, seq
  )
`;
}

function unpricedOf(scope: string): string {
  return `
  unpriced as (
    select station_run_id, named.model
    from station_run_records, jsonb_array_elements_text(body->'unpriced') as named(model)
    where kind = 'llm_call' and jsonb_typeof(body->'unpriced') = 'array' ${scope}
  )
`;
}

// Tokens in are everything the model read: what it read from its cache, and what it wrote to it, are counted apart from the rest, and on a second turn the rest is a handful.
function tokensIn(counts: string): string {
  return `coalesce((${counts}->>'input_tokens')::numeric, 0)
        + coalesce((${counts}->>'cache_creation_input_tokens')::numeric, 0)
        + coalesce((${counts}->>'cache_read_input_tokens')::numeric, 0)`;
}

function tokensOut(counts: string): string {
  return `coalesce((${counts}->>'output_tokens')::numeric, 0)`;
}

/** The part of tokens in that was read from the cache, which costs a tenth of the rest. */
function tokensCacheRead(counts: string): string {
  return `coalesce((${counts}->>'cache_read_input_tokens')::numeric, 0)`;
}

/** What one line version's station spent on one model in one repository, for GET /metrics: the BY_MODEL rollup grouped five ways at once. A visit that named no model is attributed to the model in its run input's agentSettings. */
export interface CostSeriesRow {
  lineId: string;
  pipelineVersion: string;
  outcome: string;
  nodeId: string;
  model: string;
  repo: string;
  costUsd: number;
  tokensIn: number;
  /** Counted in tokensIn as well. */
  tokensCacheRead: number;
  tokensOut: number;
}

const BY_MODEL = byModel("");

const SERIES_SQL = `
  with ${BY_MODEL}
  select * from (
    select ar.line_id, ${pipelineVersionSql("ar.line_hash")}, coalesce(ar.outcome, '') as outcome, sr.node_id, coalesce(lt.model, sr.input->'agentSettings'->>'model', '') as model, coalesce(ar.repo, '') as repo,
      round(coalesce(sum(lt.cost_usd), 0), ${COST_DECIMALS}) as cost_usd,
      coalesce(sum(lt.tokens_in), 0) as tokens_in,
      coalesce(sum(lt.tokens_cache_read), 0) as tokens_cache_read,
      coalesce(sum(lt.tokens_out), 0) as tokens_out
    from station_runs sr
    join assembly_runs ar on ar.id = sr.assembly_run_id
    join totals lt on lt.station_run_id = sr.station_run_id
    group by 1, 2, 3, 4, 5, 6
  ) series
  order by line_id collate "C", pipeline_version collate "C", outcome collate "C", node_id collate "C", model collate "C", repo collate "C"
`;

export async function costSeries(client: Queryable): Promise<CostSeriesRow[]> {
  const { rows } = await client.query<Record<string, string>>(SERIES_SQL);

  return rows.map((row) => ({
    lineId: row.line_id!,
    pipelineVersion: row.pipeline_version!,
    outcome: row.outcome!,
    nodeId: row.node_id!,
    model: row.model!,
    repo: row.repo!,
    costUsd: Number(row.cost_usd),
    tokensIn: Number(row.tokens_in),
    tokensCacheRead: Number(row.tokens_cache_read),
    tokensOut: Number(row.tokens_out),
  }));
}

export interface MissingCostCount {
  lineId: string;
  count: number;
}

const BY_VISIT = byVisit("");

/** Agent visits that made model calls and stated no price for them, by line: the anomaly `internal.cost.missing` raises, as a number to watch. A visit with no llm_call record at all is not counted; it may not have called a model. */
export async function missingCostByLine(client: Queryable): Promise<MissingCostCount[]> {
  const { rows } = await client.query<Record<string, string>>(`
    with ${BY_VISIT}
    select ar.line_id, count(*)::text as count
    from station_runs sr
    join assembly_runs ar on ar.id = sr.assembly_run_id
    left join totals lt on lt.station_run_id = sr.station_run_id
    where sr.agent_definition_hash is not null and sr.report is not null and lt.cost_usd is null
      and exists (select 1 from station_run_records r where r.station_run_id = sr.station_run_id and r.kind = 'llm_call')
    group by ar.line_id order by ar.line_id collate "C"
  `);

  return rows.map((row) => ({ lineId: row.line_id!, count: Number(row.count) }));
}

// snake_case mirrors Postgres's own column names verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
interface CostsRowRaw {
  key: string | null;
  cost_usd: string;
  tokens_in: string;
  tokens_out: string;
  visits: string;
  visits_missing_cost: string;
  unpriced: string[];
}
/* eslint-enable @typescript-eslint/naming-convention */

function toCostsRow(row: CostsRowRaw): CostsRow {
  return {
    key: row.key,
    costUsd: Number(row.cost_usd),
    tokensIn: Number(row.tokens_in),
    tokensOut: Number(row.tokens_out),
    visits: Number(row.visits),
    visitsMissingCost: Number(row.visits_missing_cost),
    unpriced: row.unpriced,
  };
}
