// Row <-> domain mapping, and the one place a caller chooses pool vs. a transaction's own client.

import type { Pool, PoolClient } from "pg";
import type { NodeVisit } from "@re-cinq/floor-assembly-lines";
import { itemsOf, producedValue } from "./fan-items.js";
import { canonicalRepo } from "./repo-name.js";
import { subjectCandidates } from "./subject-key.js";
import type { AgentSettings, Brief, Item, Report, Run, Visit } from "./types.js";

export type Queryable = Pool | PoolClient;

// snake_case mirrors Postgres's own column names verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
export interface RunRow {
  id: string;
  line_id: string;
  line_hash: string;
  repo: string | null;
  subject_key: string | null;
  start_items: Record<string, Item>;
  outcome: string | null;
  reason: string | null;
  created_at: Date;
  finished_at: Date | null;
}

/** A run as the list reads it: with the position the next page starts after. */
export interface ListedRunRow extends RunRow {
  cursor_created_at: string;
}

export interface StationRunRow {
  station_run_id: string;
  assembly_run_id: string;
  node_id: string;
  iteration: number;
  station_hash: string | null;
  agent_definition_hash: string | null;
  input: { brief: Brief; agentSettings: AgentSettings | null; resumedFrom: string | null; dispatchTags: string[] };
  report: Report | null;
  worker: string | null;
  requested_by: string | null;
  branch: number | null;
  deadline: Date | null;
  opened_at: Date;
  finished_at: Date | null;
}
/* eslint-enable @typescript-eslint/naming-convention */

export function toRun(row: RunRow): Run {
  return {
    id: row.id,
    lineId: row.line_id,
    lineHash: row.line_hash,
    repo: row.repo,
    subjectKey: row.subject_key,
    startItems: row.start_items,
    outcome: row.outcome,
    reason: row.reason,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export function toVisit(row: StationRunRow): Visit {
  return {
    id: row.station_run_id,
    runId: row.assembly_run_id,
    nodeId: row.node_id,
    iteration: row.iteration,
    stationHash: row.station_hash,
    agentDefinitionHash: row.agent_definition_hash,
    brief: row.input.brief,
    report: row.report,
    worker: row.worker,
    requestedBy: row.requested_by,
    branch: row.branch,
    deadline: row.deadline,
    openedAt: row.opened_at,
    finishedAt: row.finished_at,
    resumedFrom: row.input.resumedFrom,
    agentSettings: row.input.agentSettings,
  };
}

/** `fanOvers` maps a fan-out source's node id to the produced item that lists its items. */
export function toNodeVisit(visit: Visit, fanOvers: ReadonlyMap<string, string> = new Map()): NodeVisit {
  return {
    nodeId: visit.nodeId,
    iteration: visit.iteration,
    outcome: visit.report?.outcome ?? null,
    requestedBy: visit.requestedBy,
    ...(visit.branch === null ? {} : { branch: visit.branch }),
    ...branchesOf(visit, fanOvers),
  };
}

function branchesOf(visit: Visit, fanOvers: ReadonlyMap<string, string>): { branches?: number } {
  const over = fanOvers.get(visit.nodeId);
  const listed = over === undefined ? undefined : producedValue(visit, over);

  return listed === undefined ? {} : { branches: itemsOf(listed).length };
}

export async function getWith(connection: Queryable, runId: string): Promise<Run | null> {
  const { rows } = await connection.query(`select * from assembly_runs where id = $1`, [runId]);

  return rows[0] ? toRun(rows[0]) : null;
}

/** `station` is a station definition's id, `since` a floor on when the visit opened. */
export interface VisitFilter {
  station?: string;
  since?: Date;
}

export async function visitsWith(connection: Queryable, runId: string, filter: VisitFilter = {}): Promise<Visit[]> {
  const conditions = ["assembly_run_id = $1"];
  const values: unknown[] = [runId];

  addCondition(conditions, values, "station_hash in (select hash from definitions where kind = 'station' and id = $%)", filter.station);
  addCondition(conditions, values, "opened_at >= $%", filter.since);
  const { rows } = await connection.query(`select * from station_runs where ${conditions.join(" and ")} order by id`, values);

  return rows.map(toVisit);
}

export async function visitWith(connection: Queryable, visitId: string): Promise<Visit | null> {
  const { rows } = await connection.query(`select * from station_runs where station_run_id = $1`, [visitId]);

  return rows[0] ? toVisit(rows[0]) : null;
}

export async function visitsByIdsWith(connection: Queryable, visitIds: string[]): Promise<Visit[]> {
  const { rows } = await connection.query(`select * from station_runs where station_run_id = any($1::uuid[])`, [visitIds]);

  return rows.map(toVisit);
}

/** Appends `template` (its `$%` replaced with the next placeholder) to `conditions` and its value to `values`, unless the value is undefined. */
export function addCondition(conditions: string[], values: unknown[], template: string, value: unknown): void {
  if (value === undefined) return;
  values.push(value);
  conditions.push(template.replace("$%", `$${values.length}`));
}

/** Undefined adds nothing, null asks for no repo, a name is matched in its canonical spelling. */
export function addRepoCondition(conditions: string[], values: unknown[], column: string, repo: string | null | undefined): void {
  if (repo === null) conditions.push(`${column} is null`);
  if (typeof repo === "string") addCondition(conditions, values, `${column} = $%`, canonicalRepo(repo));
}

export async function withTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query("begin");
    const result = await work(client);

    await client.query("commit");

    return result;
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

export function addSubjectCondition(conditions: string[], values: unknown[], subjectKey: string | undefined): void {
  if (subjectKey === undefined) return;

  const { argument, exact, folded } = subjectCandidates(subjectKey);

  values.push([exact, folded], exact, argument);
  const [keys, written, named] = [values.length - 2, values.length - 1, values.length];

  conditions.push(`subject_key = any($${keys}::text[]) and (subject_key = $${written} or start_items -> $${named}::text ->> 'kind' = 'git')`);
}
