// The queue (docs/api_sketch.md, "Events"): the feed workers poll and claim, and the one write path a visit token is trusted with.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { z } from "zod";
import { enforce, scheduleOfTick, type LineBody, type StationBody, type Visit } from "@floor/store";
import { reportRefusalOf } from "@re-cinq/floor-assembly-lines";
import type { Report } from "@re-cinq/floor-contracts";
import type { Deps } from "../deps.js";
import { VISITS_TOO, type Credentials } from "../auth.js";
import { HTTP_CREATED, HTTP_NO_CONTENT } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, forbidden, notFound } from "../problem.js";
import { claimEventsSchema, enqueueEventSchema, failEventSchema } from "../schemas.js";
import { routeReported } from "../engine/route.js";
import { WORKER_EVENT_NAMES } from "../worker-events.js";



const DEFAULT_FEED_LIMIT = 50;
const MAX_FEED_LIMIT = 200;

export function registerEventRoutes(server: Server, deps: Deps): void {
  server.route({ method: "GET", path: "/events", handler: (request, toolkit) => feed(deps, request, toolkit) });
  server.route({ method: "GET", path: "/events/{id}", handler: (request, toolkit) => getOne(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events", options: { auth: VISITS_TOO }, handler: (request, toolkit) => enqueue(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/claim", handler: (request, toolkit) => claim(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/{id}/ack", handler: (request, toolkit) => ack(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/{id}/fail", handler: (request, toolkit) => fail(deps, request, toolkit) });
}

async function feed(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const query = request.query as Record<string, string | undefined>;
  const filter = { after: query.since, name: query.name, runId: query.run, visitId: query["station-run"], limit: feedLimitOf(query.limit) };

  if (!hasFeedFilter(filter)) return badRequest(toolkit, "at least one filter is required: since, name, run, or station-run");

  return deps.events.feed(filter);
}

function hasFeedFilter(filter: { after?: string; name?: string; runId?: string; visitId?: string }): boolean {
  return [filter.after, filter.name, filter.runId, filter.visitId].some((value) => value !== undefined);
}

function feedLimitOf(value: string | undefined): number {
  const parsed = value ? Number(value) : DEFAULT_FEED_LIMIT;

  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, MAX_FEED_LIMIT) : DEFAULT_FEED_LIMIT;
}

async function getOne(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const event = await deps.events.get(request.params.id as string);

  return event ?? notFound(toolkit, `no event "${request.params.id}"`);
}

async function enqueue(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(enqueueEventSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid event", parsed.errors);
  const credentials = request.auth.credentials as Credentials;
  const guarded = guardPost(credentials, parsed.value);

  if (guarded) return forbidden(toolkit, guarded);
  const visit = await reportedVisit(deps, parsed.value);
  const refusal = await refusalOfReport(deps, visit, parsed.value.payload);

  if (refusal) return refusal(toolkit);
  const event = await deps.events.enqueue({ ...parsed.value, runId: parsed.value.runId ?? visit?.runId });

  return toolkit.response(event).code(HTTP_CREATED);
}

// A report names its visit, not its run; stamping the run keeps it in that run's own trail of events.
async function reportedVisit(deps: Deps, event: { name: string; payload: Record<string, unknown> }): Promise<Visit | null | undefined> {
  const visitId = z.uuid().safeParse(event.payload.visitId);

  if (event.name !== "station_run.reported" || !visitId.success) return undefined;

  return deps.runs.visit(visitId.data);
}

type Answer = (toolkit: ResponseToolkit) => ReturnType<ResponseToolkit["response"]>;

// The station a visit was pinned to says which outcomes it may report; a report outside them is refused at the door.
async function refusalOfReport(deps: Deps, visit: Visit | null | undefined, payload: Record<string, unknown>): Promise<Answer | null> {
  if (visit === undefined) return null;
  if (visit === null) return (toolkit) => notFound(toolkit, `no visit "${String(payload.visitId)}"`);
  const route = routeReported(payload);

  if (route.kind === "invalid") return (toolkit) => badRequest(toolkit, route.reason);
  const reason = await reportReasonOf(deps, visit, route.report);

  return reason === undefined ? null : (toolkit) => badRequest(toolkit, reason);
}

async function reportReasonOf(deps: Deps, visit: Visit, report: Report): Promise<string | undefined> {
  const [station, run] = await Promise.all([stationOfVisit(deps, visit), deps.runs.get(visit.runId)]);

  enforce(run, `run "${visit.runId}" is gone`);
  const line = await deps.definitions.byHash<LineBody>("line", run.lineId, run.lineHash);

  enforce(line, `line "${run.lineId}" is gone`);

  return reportRefusalOf({ line: line.body, nodeId: visit.nodeId, stationOf: () => station, report });
}

async function stationOfVisit(deps: Deps, visit: Visit): Promise<StationBody | undefined> {
  if (!visit.stationHash) return undefined;
  const station = await deps.definitions.byHashOnly<StationBody>("station", visit.stationHash);

  enforce(station, `station "${visit.stationHash}" is gone`);

  return station.body;
}

async function claim(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(claimEventsSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid claim request", parsed.errors);
  const workerHeader = request.headers["x-worker-id"];
  const claimedBy = typeof workerHeader === "string" ? workerHeader : request.info.remoteAddress;
  const claimed = await deps.events.claim({ names: WORKER_EVENT_NAMES, tags: parsed.value.tags, limit: parsed.value.limit, claimedBy });

  return claimed.length > 0 ? claimed : toolkit.response().code(HTTP_NO_CONTENT);
}

async function ack(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  await deps.events.ack(request.params.id as string);

  return toolkit.response().code(HTTP_NO_CONTENT);
}

async function fail(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(failEventSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid fail request", parsed.errors);
  const id = request.params.id as string;
  const failure = parsed.value;

  await (failure.permanent ? deps.events.deadLetter(id, failure.error) : deps.events.fail(id, failure.error));

  return toolkit.response().code(HTTP_NO_CONTENT);
}

function guardPost(credentials: Credentials, event: { name: string; payload: Record<string, unknown> }): string | null {
  return guardVisitPost(credentials, event) ?? guardTick(event) ?? guardInternal(event);
}

// A run a tick starts is remembered as started by that schedule, so only the schedule itself posts one.
function guardTick(event: { name: string }): string | null {
  const schedule = scheduleOfTick(event.name);

  return schedule === null ? null : `a schedule's tick is the schedule's to post: POST /schedules/${schedule}/trigger sends one now`;
}

// A run that a line starts on a run's internal event is remembered as started the way that run was, so only the floor itself posts one.
function guardInternal(event: { name: string }): string | null {
  return event.name.startsWith("internal.") ? "an internal event is the floor's own to post" : null;
}

function guardVisitPost(credentials: Credentials, event: { name: string; payload: Record<string, unknown> }): string | null {
  if (credentials.kind !== "visit") return null;
  if (event.name !== "station_run.reported") return "a visit token may only post station_run.reported";
  if (event.payload.visitId !== credentials.visitId) return "a visit token may only post for its own visit";

  return null;
}
