// Station runs (docs/api_sketch.md, "Station runs"): read-only except for a visit's own records; a report itself still arrives as an event.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import type { VisitCost } from "@re-cinq/floor-contracts";
import type { Deps } from "../deps.js";
import { VISITS_TOO, refusalForVisit, type Credentials } from "../auth.js";
import { HTTP_CREATED } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, forbidden, notFound } from "../problem.js";
import { readableRecordKindSchema, recordListSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { dateOf } from "./date-of.js";
import { isUuid } from "./own-visit.js";
import { readBatch, type RecordBatch } from "./record-batch.js";
import { pageLimitOf, recordsQuerySchema, visitsQuerySchema } from "./query.js";

export function registerStationRunRoutes(server: Server, deps: Deps): void {
  server.route({ method: "GET", path: "/station-runs", handler: (request, toolkit) => list(deps, request, toolkit) });
  server.route({ method: "GET", path: "/station-runs/{id}", handler: (request, toolkit) => getOne(deps, request, toolkit) });
  server.route({ method: "POST", path: "/station-runs/{id}/records", options: { auth: VISITS_TOO }, handler: (request, toolkit) => createRecords(deps, request, toolkit) });
  server.route({ method: "GET", path: "/station-runs/{id}/records", options: { auth: VISITS_TOO }, handler: (request, toolkit) => listRecords(deps, request, toolkit) });
}

async function list(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const query = request.query as Record<string, string | undefined>;

  if (!query.run) return badRequest(toolkit, "filter required: run");
  const parsed = parseBody(visitsQuerySchema, query);

  if (!parsed.success) return badRequest(toolkit, "invalid query", parsed.errors);
  const visits = await deps.runs.visits(query.run, { station: query.station, since: dateOf(query.since) });

  const listed = visits.filter((visit) => matches(visit, query));
  const counted = await deps.records.latestForVisits(listed.map((visit) => visit.id), "llm_call");

  return { items: listed.map((visit) => ({ ...visit, cost: costOfLatest(counted.get(visit.id)) })) };
}

async function getOne(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const visitId = request.params.id as string;

  if (!isUuid(visitId)) return notFound(toolkit, `nothing is at ${request.path}`);
  const visit = await deps.runs.visit(visitId);

  if (!visit) return notFound(toolkit, `no station run "${visitId}"`);
  const counted = await deps.records.latest(visitId, "llm_call");

  return { ...visit, cost: costOfLatest(counted) };
}

const SAID = ["text", "failed", "storedRef"];

// What the agent counted and what it cost, without what it said, or where that is stored: those are the visit's report, and its records.
function costOfLatest(latest: { body: unknown } | null | undefined): VisitCost | null {
  if (!latest) return null;
  const kept = Object.entries(latest.body as Record<string, unknown>).filter(([name]) => !SAID.includes(name));

  return Object.fromEntries(kept) as VisitCost;
}

function createRecords(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  if (!isUuid(request.params.id as string)) return notFound(toolkit, `nothing is at ${request.path}`);
  const parsed = parseBody(recordListSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid records", parsed.errors);
  const visitId = request.params.id as string;
  const guarded = refusalForVisit(request.auth.credentials as Credentials, visitId);

  if (guarded) return forbidden(toolkit, guarded);

  return appendRecords(deps, toolkit, visitId, parsed.value.records);
}

async function appendRecords(deps: Deps, toolkit: ResponseToolkit, visitId: string, records: unknown[]) {
  try {
    return await writeBatch(deps, toolkit, visitId, readBatch(records));
  } catch (error) {
    return badRequest(toolkit, error instanceof Error ? error.message : "could not append the record(s)");
  }
}

// A batch with a refused record still has its sound llm_call records written: what a model call cost is never dropped.
async function writeBatch(deps: Deps, toolkit: ResponseToolkit, visitId: string, batch: RecordBatch) {
  if (batch.errors.length === 0) return toolkit.response({ items: await deps.records.append(visitId, batch.sound) }).code(HTTP_CREATED);
  const calls = batch.sound.filter((record) => record.kind === "llm_call");
  const written = calls.length > 0 ? await deps.records.append(visitId, calls) : [];

  return badRequest(toolkit, `records were refused: ${written.length} llm_call record(s) of the batch written, the rest left out`, batch.errors);
}

async function listRecords(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  if (!isUuid(request.params.id as string)) return notFound(toolkit, `nothing is at ${request.path}`);
  const query = request.query as Record<string, string | undefined>;

  if (!query.kind) return badRequest(toolkit, "filter required: kind");
  const kind = readableRecordKindSchema.safeParse(query.kind);

  if (!kind.success) return badRequest(toolkit, `invalid kind "${query.kind}"`);
  const visitId = request.params.id as string;
  const guarded = refusalForVisit(request.auth.credentials as Credentials, visitId);

  if (guarded) return forbidden(toolkit, guarded);

  const parsed = parseBody(recordsQuerySchema, query);

  if (!parsed.success) return badRequest(toolkit, "invalid query", parsed.errors);

  if (!isUuid(visitId)) return { items: [], nextCursor: null };

  return deps.records.list(visitId, kind.data, { after: sinceOf(query.since), limit: pageLimitOf(query.limit) });
}

function sinceOf(value: string | undefined): number | undefined {
  return value === undefined ? undefined : Number(value);
}

function matches(visit: { nodeId: string; report: unknown }, query: Record<string, string | undefined>): boolean {
  return matchesNode(visit, query.node) && matchesOpen(visit, query.open);
}

function matchesNode(visit: { nodeId: string }, node: string | undefined): boolean {
  return !node || visit.nodeId === node;
}

function matchesOpen(visit: { report: unknown }, open: string | undefined): boolean {
  if (open === "true") return visit.report === null;
  if (open === "false") return visit.report !== null;

  return true;
}
