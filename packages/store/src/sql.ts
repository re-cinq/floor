// The mutations and list query behind the store; the report, settle and reopen writes lock their row, decide in run-settling.ts / visit-report.ts, then save.

import { canonicalRepo, canonicalRepoOrNull, repoLineId } from "./repo-name.js";
import type { PoolClient } from "pg";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { decodeRunCursor, type RunPosition } from "./run-cursor.js";
import { addCondition, addRepoCondition, addSubjectCondition, toRun, toVisit, type Queryable, type StationRunRow } from "./rows.js";
import type { Run, Visit } from "./types.js";
import { reopened, settled, type SettleInput } from "./run-settling.js";
import { applyReport, type ReportWrite } from "./visit-report.js";
import { enforceNoOtherOpenIteration, type OpenContext } from "./open-visit.js";
import type { GivenUpVisit } from "./run-store.js";
import type { OpenVisit } from "./run-advance.js";
import type { Page, RunFilter, RunStart, StartRunInput } from "./run-shapes.js";

export async function insertRun(
  client: PoolClient,
  input: StartRunInput,
  derived: { lineHash: string; subjectKey: string | null; createdAt: Date },
): Promise<Run | null> {
  const { lineHash, subjectKey, createdAt } = derived;
  const { rows } = await client.query(
    `insert into assembly_runs (id, line_id, line_hash, repo, subject_key, start_items, started_by_schedule, created_at)
     values (gen_random_uuid(), $1, $2, $3, $4, $5::jsonb, $6, $7)
     on conflict (repo, subject_key) where subject_key is not null and finished_at is null do nothing
     returning *`,
    [input.lineId, lineHash, canonicalRepoOrNull(input.repo), subjectKey, JSON.stringify(input.startItems), input.schedule ?? null, createdAt],
  );

  return rows[0] ? toRun(rows[0]) : null;
}

/** Null for a run that is not there. */
export async function runStartOf(client: Queryable, runId: string): Promise<RunStart | null> {
  const { rows } = await client.query(`select started_by_schedule as schedule from assembly_runs where id = $1`, [runId]);
  const row: { schedule: string | null } | undefined = rows[0];

  if (!row) return null;

  return row.schedule === null ? { kind: "service" } : { kind: "schedule", name: row.schedule };
}

export async function openRunBySubject(client: Queryable, repo: string | null, subjectKey: string): Promise<Run | null> {
  const conditions = ["repo is not distinct from $1", "finished_at is null"];
  const values: unknown[] = [canonicalRepoOrNull(repo)];

  addSubjectCondition(conditions, values, subjectKey);
  values.push(subjectKey);
  const { rows } = await client.query(`select * from assembly_runs where ${conditions.join(" and ")} order by subject_key = $${values.length} desc limit 1`, values);

  return rows[0] ? toRun(rows[0]) : null;
}

export async function settleRun(client: PoolClient, settle: SettleInput): Promise<Run> {
  const { rows } = await client.query("select * from assembly_runs where id = $1 for update", [settle.runId]);

  enforce(rows[0], `run "${settle.runId}" is already finished`);
  const next = settled(toRun(rows[0]), settle);
  const { rows: updated } = await client.query(
    `update assembly_runs set outcome = $2, reason = $3, finished_at = $4
     where id = $1
     returning *`,
    [settle.runId, next.outcome, next.reason, next.finishedAt],
  );
  const run = toRun(updated[0]);

  console.log(`floor store: run ${run.id} settled as ${run.outcome}`);

  return run;
}

/** Takes a settled run back to open; null for a run that was open already. A second open run on its subject breaks `assembly_runs_subject_open`. */
export async function reopenRun(client: PoolClient, runId: string): Promise<Run | null> {
  const { rows } = await client.query("select * from assembly_runs where id = $1 for update", [runId]);
  const next = rows[0] ? reopened(toRun(rows[0])) : null;

  if (!next) return null;
  const { rows: updated } = await client.query(
    `update assembly_runs set outcome = $2, reason = $3, finished_at = $4
     where id = $1
     returning *`,
    [runId, next.outcome, next.reason, next.finishedAt],
  );

  return toRun(updated[0]);
}

export async function openVisitRows(client: PoolClient, runId: string): Promise<OpenVisit[]> {
  const { rows } = await client.query(
    `select station_run_id, input, dispatch.claimed_by
     from station_runs
     left join events dispatch on dispatch.run_id = assembly_run_id and dispatch.name = 'station_run.dispatch' and dispatch.payload->>'visitId' = station_run_id::text
     where assembly_run_id = $1 and report is null`,
    [runId],
  );

  return rows.map(toOpenVisitRow);
}

// snake_case mirrors Postgres's own column name verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
function toOpenVisitRow(row: { station_run_id: string; input: { dispatchTags?: string[] }; claimed_by: string | null }): OpenVisit {
  return { visitId: row.station_run_id, dispatchTags: row.input.dispatchTags ?? [], claimedBy: row.claimed_by };
}
/* eslint-enable @typescript-eslint/naming-convention */

/** Whether any run of the line is still open. */
export async function lineHasOpenRun(connection: Queryable, lineId: string): Promise<boolean> {
  const { rows } = await connection.query(`select 1 from assembly_runs where line_id = $1 and finished_at is null limit 1`, [lineId]);

  return rows.length > 0;
}

/** Whether the repository has a run of the line still open on one of its own versions of it. */
export async function repoLineHasOpenRun(connection: Queryable, lineId: string, repo: string): Promise<boolean> {
  const { rows } = await connection.query(
    `select 1 from assembly_runs run
     where run.line_id = $1 and run.repo = $2 and run.finished_at is null
       and exists (select 1 from definitions where kind = 'repo_line' and id = $3 and hash = run.line_hash)
     limit 1`,
    [lineId, canonicalRepo(repo), repoLineId(lineId, repo)],
  );

  return rows.length > 0;
}

/** The node of the run's most recently opened open visit; with none open, of the last visit opened; null with no visits. */
export async function currentNodeOf(connection: Queryable, runId: string): Promise<string | null> {
  const { rows } = await connection.query(
    `select node_id from station_runs where assembly_run_id = $1 order by (report is null) desc, id desc limit 1`,
    [runId],
  );

  return rows[0]?.node_id ?? null;
}

export async function insertVisit(client: PoolClient, opening: { runId: string; context: OpenContext; openedAt: Date }): Promise<{ visit: Visit; created: boolean }> {
  const { runId, context, openedAt } = opening;
  const input = {
    brief: context.brief,
    agentSettings: context.agentSettings,
    resumedFrom: context.resumedFrom,
    dispatchTags: context.dispatchTags,
  };

  const { rows } = await client.query(
    `insert into station_runs (station_run_id, assembly_run_id, node_id, iteration, station_hash, agent_definition_hash, input, requested_by, deadline, branch, opened_at)
     values (gen_random_uuid(), $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10)
     on conflict (assembly_run_id, node_id, iteration, (coalesce(branch, -1))) do update set input = station_runs.input
     returning *, (xmax = 0) as created`,
    [runId, context.nodeId, context.iteration, context.stationHash, context.agentDefinitionHash, JSON.stringify(input), context.requestedBy, context.deadline, context.branch, openedAt],
  );
  const row = rows[0] as StationRunRow & { created: boolean };

  return { visit: toVisit(row), created: row.created };
}

export async function writeReport(client: PoolClient, write: ReportWrite): Promise<{ visit: Visit; isFirst: boolean }> {
  const { rows } = await client.query("select * from station_runs where station_run_id = $1 for update", [write.visitId]);

  enforce(rows[0], `no visit "${write.visitId}"`);
  const stored = rows[0] as StationRunRow;
  const next = applyReport({ report: stored.report, worker: stored.worker, finishedAt: stored.finished_at }, write);
  const { rows: updated } = await client.query(
    `update station_runs set report = $2::jsonb, worker = $3, finished_at = $4
     where station_run_id = $1
     returning *`,
    [write.visitId, JSON.stringify(next.report), next.worker, next.finishedAt],
  );
  const visit = toVisit(updated[0] as StationRunRow);

  console.log(`floor store: visit ${visit.id} reported ${visit.report?.outcome}`);

  return { visit, isFirst: stored.report === null };
}

export function listQuery(filter: RunFilter, page: Page): { text: string; values: unknown[] } {
  const conditions: string[] = [];
  const values: unknown[] = [];

  addCondition(conditions, values, "line_id = $%", filter.lineId);
  addRepoCondition(conditions, values, "repo", filter.repo);
  addSubjectCondition(conditions, values, filter.subjectKey);
  addCondition(conditions, values, "created_at >= $%", filter.since);
  if (filter.open !== undefined) conditions.push(filter.open ? "finished_at is null" : "finished_at is not null");
  if (page.cursor) conditions.push(afterCursor(values, decodeRunCursor(page.cursor)));
  values.push(page.limit);

  const where = conditions.length > 0 ? `where ${conditions.join(" and ")}` : "";

  return { text: `select *, created_at::text as cursor_created_at from assembly_runs ${where} order by created_at desc, id desc limit $${values.length}`, values };
}

function afterCursor(values: unknown[], position: RunPosition): string {
  values.push(position.createdAt, position.id);

  return `(created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`;
}

/** Which of these hashes the blobs table actually holds, for a line's `files` to be checked against before a run starts on them. */
export async function blobHashesExist(client: Queryable, hashes: string[]): Promise<Set<string>> {
  if (hashes.length === 0) return new Set();
  const { rows } = await client.query(`select hash from blobs where hash = any($1::text[])`, [hashes]);

  return new Set(rows.map((row: { hash: string }) => row.hash));
}

export interface OpenVisitsToClose {
  runId: string;
  now: Date;
  /** An open run's machine visits are still working; a reopened run's were aborted when it settled. */
  humanOnly: boolean;
}

/** A start from outside closes the run's open visits first, so the kernel's replay never sees a node left open behind the one a person just started. No walk advance: the visit opened next is what moves the run. */
export async function closeOpenVisits(client: PoolClient, closing: OpenVisitsToClose): Promise<Visit[]> {
  const { rows } = await client.query(
    `update station_runs set report = '{"outcome":"cancelled"}'::jsonb, finished_at = $2
     where assembly_run_id = $1 and report is null
       and (not $3 or station_hash in (select hash from definitions where kind = 'station' and body->>'kind' = 'human'))
     returning *`,
    [closing.runId, closing.now, closing.humanOnly],
  );

  return rows.map(toVisit);
}

/** Every open visit whose deadline has passed; a human visit's deadline is null, so it never matches. */
export async function overdueVisitRows(client: Queryable, now: Date): Promise<Visit[]> {
  const { rows } = await client.query(`select * from station_runs where report is null and deadline < $1`, [now]);

  return rows.map(toVisit);
}

// The run id narrows the join to one run's visits, and the visit id is compared as text so no payload can fail the cast.
export async function givenUpVisitRows(client: Queryable): Promise<GivenUpVisit[]> {
  const { rows } = await client.query(
    `select s.station_run_id as "visitId", e.last_error as error
     from events e
     join station_runs s on s.assembly_run_id = e.run_id and s.station_run_id::text = e.payload->>'visitId'
     join assembly_runs r on r.id = s.assembly_run_id
     where e.dead_at is not null and e.name = 'station_run.dispatch' and s.report is null and r.finished_at is null`,
  );

  return rows as GivenUpVisit[];
}

export async function extendVisitDeadline(client: Queryable, visitId: string, deadline: Date): Promise<void> {
  await client.query(`update station_runs set deadline = $2 where station_run_id = $1 and report is null`, [visitId, deadline]);
}

export interface NodeVisitCount {
  openVisit: Visit | null;
  highestIteration: number;
}

export async function nodeVisitCount(client: Queryable, runId: string, nodeId: string): Promise<NodeVisitCount> {
  const { rows } = await client.query(
    `select * from station_runs where assembly_run_id = $1 and node_id = $2 order by iteration desc`,
    [runId, nodeId],
  );
  const visits = rows.map(toVisit);

  return { openVisit: visits.find((visit) => visit.report === null) ?? null, highestIteration: visits.at(0)?.iteration ?? 0 };
}

export async function enforceNoOtherOpenVisit(connection: Queryable, runId: string, nodeId: string, iteration: number): Promise<void> {
  const { openVisit } = await nodeVisitCount(connection, runId, nodeId);

  enforceNoOtherOpenIteration(openVisit, { nodeId, iteration });
}

/** Serialises what follows within a transaction for one run, so work that reads the run's visits and acts on them sees every report already committed. */
export async function lockRun(client: PoolClient, runId: string): Promise<void> {
  await client.query("select pg_advisory_xact_lock(hashtext($1))", [runId]);
}
