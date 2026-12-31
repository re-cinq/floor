// The queue (docs/api_sketch.md, "Events"): the feed workers poll and claim, and the one write path a visit token is trusted with.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { clusterTag, enforce, scheduleOfTick, versionOfRun, type StationBody, type Visit } from "@floor/store";
import { PAUSED_WORKER_EVENT_NAMES, WORKER_EVENT_NAMES, keyRefusalOf, reportRefusalOf } from "@re-cinq/floor-assembly-lines";
import type { Report } from "@re-cinq/floor-contracts";
import type { Deps } from "../deps.js";
import { CLUSTERS_TOO, VISITS_AND_CLUSTERS_TOO, type Credentials } from "../auth.js";
import { HTTP_CREATED, HTTP_NO_CONTENT } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, conflict, forbidden, notFound } from "../problem.js";
import { clusterClaimant, isClaimedBy } from "./cluster-claim.js";
import { claimEventsSchema, failEventSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { postedEventSchema } from "../schemas.js";
import { routeReported } from "../engine/route.js";
import { isSerialId } from "./own-visit.js";
import { eventsQuerySchema, pageLimitOf } from "./query.js";

const UNNAMED_WORKER = "x-worker-id must name a worker";

export function registerEventRoutes(server: Server, deps: Deps): void {
  server.route({ method: "GET", path: "/events", handler: (request, toolkit) => feed(deps, request, toolkit) });
  server.route({ method: "GET", path: "/events/{id}", handler: (request, toolkit) => getOne(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events", options: { auth: VISITS_AND_CLUSTERS_TOO }, handler: (request, toolkit) => enqueue(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/claim", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => claim(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/{id}/ack", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => ack(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/{id}/fail", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => fail(deps, request, toolkit) });
  server.route({ method: "POST", path: "/events/{id}/renew", handler: (request, toolkit) => renew(deps, request, toolkit) });
}

async function feed(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const query = request.query as Record<string, string | undefined>;
  const filter = { after: query.since, name: query.name, runId: query.run, visitId: query["station-run"], limit: pageLimitOf(query.limit) };

  if (!hasFeedFilter(filter)) return badRequest(toolkit, "at least one filter is required: since, name, run, or station-run");

  const parsed = parseBody(eventsQuerySchema, query);

  if (!parsed.success) return badRequest(toolkit, "invalid query", parsed.errors);

  return deps.events.feed(filter);
}

function hasFeedFilter(filter: { after?: string; name?: string; runId?: string; visitId?: string }): boolean {
  return [filter.after, filter.name, filter.runId, filter.visitId].some((value) => value !== undefined);
}

async function getOne(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const id = request.params.id as string;

  if (!isSerialId(id)) return notFound(toolkit, `nothing is at ${request.path}`);
  const event = await deps.events.get(id);

  return event ?? notFound(toolkit, `no event "${id}"`);
}

async function enqueue(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(postedEventSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid event", parsed.errors);
  const credentials = request.auth.credentials as Credentials;
  const guarded = guardPost(credentials, parsed.value);

  if (guarded) return forbidden(toolkit, guarded);
  const { visit, refusal } = await vetPost(deps, parsed.value);

  if (refusal) return refusal(toolkit);
  const event = await deps.events.enqueue({ ...parsed.value, runId: visit?.runId ?? parsed.value.runId });

  return toolkit.response(event).code(HTTP_CREATED);
}

type Answer = (toolkit: ResponseToolkit) => ReturnType<ResponseToolkit["response"]>;

async function vetPost(deps: Deps, event: Parameters<typeof keyRefusalOf>[0] & { runId?: string }): Promise<{ visit?: Visit; refusal?: Answer }> {
  const reason = keyRefusalOf(event);

  return reason === undefined ? vetReport(deps, event) : { refusal: (toolkit) => badRequest(toolkit, reason) };
}

// A report names its visit, not its run; the visit found here stamps the run, keeping the report in that run's own trail.
async function vetReport(deps: Deps, event: { name: string; runId?: string; payload: Record<string, unknown> }): Promise<{ visit?: Visit; refusal?: Answer }> {
  if (event.name !== "station_run.reported") return {};
  const route = routeReported(event.payload);

  if (route.kind === "invalid") return { refusal: (toolkit) => badRequest(toolkit, route.reason) };
  const visit = await deps.runs.visit(route.visitId);

  if (visit === null) return { refusal: (toolkit) => notFound(toolkit, `no visit "${route.visitId}"`) };
  const reason = foreignRunReason(visit, event.runId) ?? (await reportReasonOf(deps, visit, route.report));

  return { visit, refusal: reason === undefined ? undefined : (toolkit) => badRequest(toolkit, reason) };
}

function foreignRunReason(visit: Visit, postedRunId: string | undefined): string | undefined {
  if (postedRunId === undefined || postedRunId === visit.runId) return undefined;

  return `visit "${visit.id}" is in run "${visit.runId}", not "${postedRunId}"`;
}

async function reportReasonOf(deps: Deps, visit: Visit, report: Report): Promise<string | undefined> {
  const [station, run] = await Promise.all([stationOfVisit(deps, visit), deps.runs.get(visit.runId)]);

  enforce(run, `run "${visit.runId}" is gone`);
  const line = await versionOfRun(deps.definitions, run);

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
  if (workerOf(request) === "") return badRequest(toolkit, UNNAMED_WORKER);
  const parsed = parseBody(claimEventsSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid claim request", parsed.errors);
  const credentials = request.auth.credentials as Credentials;

  const paused = await pausedClusterOf(deps, request, credentials);
  const { claimedBy, tags } = claimScopeOf(request, credentials, parsed.value.tags);
  if (!paused) await deps.workerClaims.record({ tags, claimedBy });
  const names = paused ? PAUSED_WORKER_EVENT_NAMES : WORKER_EVENT_NAMES;
  const claimed = await deps.events.claim({ names, tags, limit: parsed.value.limit, claimedBy });

  return claimed.length > 0 ? claimed : toolkit.response().code(HTTP_NO_CONTENT);
}

// A cluster token names its own cluster; a service-token claim names it in x-floor-cluster, and a paused cluster's claim takes no dispatch.
async function pausedClusterOf(deps: Deps, request: Request, credentials: Credentials): Promise<boolean> {
  if (credentials.kind === "cluster") return deps.clusters.isPaused(credentials.clusterId);
  const verdicts = await Promise.all(namedClusters(request).map((name) => deps.clusters.isPaused(name)));

  return verdicts.some(Boolean);
}

// A repeated header arrives as an array or a comma-joined string: a claim naming any paused cluster counts as paused.
function namedClusters(request: Request): string[] {
  const named = String(request.headers["x-floor-cluster"] ?? "");

  return named.split(",").map((value) => value.trim()).filter(Boolean);
}

function claimScopeOf(request: Request, credentials: Credentials, offered: string[]): { claimedBy: string; tags: string[] } {
  if (credentials.kind === "cluster") {
    const allowed = new Set([...credentials.claimTags, `cluster:${credentials.clusterId}`]);

    return { claimedBy: clusterClaimant(credentials.clusterId), tags: offered.filter((tag) => allowed.has(tag)) };
  }

  return { claimedBy: workerOf(request) ?? soleClusterClaimer(request) ?? request.info.remoteAddress, tags: offered };
}

function soleClusterClaimer(request: Request): string | undefined {
  const [cluster, ...others] = namedClusters(request);

  return cluster && others.length === 0 ? clusterTag(cluster) : undefined;
}

async function ack(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const refused = settlementRefusal(request, toolkit) ?? (await foreignClaim(deps, request, toolkit));

  if (refused) return refused;
  await deps.events.ack(request.params.id as string, await holderOf(deps, request));

  return toolkit.response().code(HTTP_NO_CONTENT);
}

async function fail(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const callRefusal = settlementRefusal(request, toolkit);

  if (callRefusal) return callRefusal;
  const parsed = parseBody(failEventSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid fail request", parsed.errors);
  const claimRefusal = await foreignClaim(deps, request, toolkit);

  if (claimRefusal) return claimRefusal;
  const id = request.params.id as string;
  const failure = parsed.value;
  const holder = await holderOf(deps, request);

  await (failure.permanent ? deps.events.deadLetter(id, failure.error, holder) : deps.events.fail(id, failure.error, holder));

  return toolkit.response().code(HTTP_NO_CONTENT);
}

function settlementRefusal(request: Request, toolkit: ResponseToolkit) {
  if (!isSerialId(request.params.id as string)) return notFound(toolkit, `nothing is at ${request.path}`);

  return workerOf(request) === "" ? badRequest(toolkit, UNNAMED_WORKER) : null;
}

async function renew(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const id = request.params.id as string;
  const worker = workerOf(request);

  if (!isSerialId(id)) return notFound(toolkit, `nothing is at ${request.path}`);
  if (!worker) return badRequest(toolkit, UNNAMED_WORKER);
  if (await deps.events.renew(id, worker)) return toolkit.response().code(HTTP_NO_CONTENT);

  return conflict(toolkit, `this worker does not hold the claim on event "${id}"`);
}

// Undefined when the header is left out; empty when it is sent and names nobody.
function workerOf(request: Request): string | undefined {
  const header = request.headers["x-worker-id"];

  return typeof header === "string" ? header.trim() : undefined;
}

// The identity a service token settles as: its claim's, so a former holder's call changes nothing. A call borrows a cluster's claim only when it names that cluster itself, so an address whose claim a cluster took over settles nothing; an event nobody holds is left to any caller; a cluster token is checked by foreignClaim instead.
async function holderOf(deps: Deps, request: Request): Promise<string | undefined> {
  const credentials = request.auth.credentials as Credentials;

  if (credentials.kind === "cluster") return undefined;

  return workerOf(request) || (await unnamedHolder(deps, request));
}

async function unnamedHolder(deps: Deps, request: Request): Promise<string | undefined> {
  const event = await deps.events.get(request.params.id as string);

  if (!event?.claimedBy) return undefined;

  return soleClusterClaimer(request) ?? (await unregisteredClaimer(deps, event.claimedBy)) ?? request.info.remoteAddress;
}

// A "cluster:<id>" claim of an id no cluster is registered under was made by a service token naming it, never by a cluster token, so that service token still holds it.
async function unregisteredClaimer(deps: Deps, claimedBy: string): Promise<string | undefined> {
  if (!claimedBy.startsWith("cluster:")) return undefined;
  const registered = (await deps.clusters.list()).some((cluster) => clusterClaimant(cluster.id) === claimedBy);

  return registered ? undefined : claimedBy;
}

// A cluster token settles only what its own cluster claimed.
async function foreignClaim(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const credentials = request.auth.credentials as Credentials;

  if (credentials.kind !== "cluster") return null;
  const event = await deps.events.get(request.params.id as string);

  return !event || isClaimedBy(event, credentials.clusterId) ? null : forbidden(toolkit, "a cluster token may only settle an event its own cluster claimed");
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
  if (credentials.kind === "cluster") return guardClusterPost(credentials, event);
  if (credentials.kind !== "visit") return null;
  if (event.name !== "station_run.reported") return "a visit token may only post station_run.reported";
  if (event.payload.visitId !== credentials.visitId) return "a visit token may only post for its own visit";

  return null;
}

function guardClusterPost(credentials: Extract<Credentials, { kind: "cluster" }>, event: { name: string; payload: Record<string, unknown> }): string | null {
  if (event.name !== "agent_definition.reported") return "a cluster token may only post agent_definition.reported";

  return event.payload.clusterId === credentials.clusterId ? null : "a cluster token may only post for its own cluster";
}
