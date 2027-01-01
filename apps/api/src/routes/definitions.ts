// Assembly lines, stations and agent definitions (docs/api_sketch.md): the same shape of CRUD three times over, one call per kind.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { z, type ZodType } from "zod";
import type { DefinitionKind, LineBody, PutResult, StationBody } from "@floor/store";
import { repoLineId, validateLine } from "@floor/store";
import type { Deps } from "../deps.js";
import { HTTP_CREATED, HTTP_NO_CONTENT } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, conflict, notFound } from "../problem.js";
import { agentDefinitionBodySchema, bodyIdSchema, lineBodySchema, stationBodySchema } from "../schemas.js";
import { registerStartRoute } from "./start.js";
import { definitionsQuerySchema } from "./query.js";

interface KindRoutes<Body> {
  base: string;
  kind: DefinitionKind;
  bodySchema: ZodType<Body>;
  guardArchive?: (deps: Deps, id: string) => Promise<string | null>;
  semanticValidate?: (deps: Deps, body: Body) => Promise<string[]>;
  put?: (deps: Deps, id: string, body: Body) => Promise<PutResult>;
}

export function registerDefinitionRoutes(server: Server, deps: Deps): void {
  registerKindRoutes(server, deps, {
    base: "assembly-lines",
    kind: "line",
    bodySchema: lineBodySchema,
    guardArchive: guardOpenRuns,
    semanticValidate: validateLineBody,
  });
  registerKindRoutes(server, deps, { base: "stations", kind: "station", bodySchema: stationBodySchema });
  registerKindRoutes(server, deps, {
    base: "agent-definitions",
    kind: "agent_definition",
    bodySchema: agentDefinitionBodySchema,
    guardArchive: guardStationsNaming,
    put: (routeDeps, id, body) => routeDeps.clusters.putAgentDefinition(id, body),
  });
  registerRepoLineRoutes(server, deps);
  registerStartRoute(server, deps);
}

function registerKindRoutes<Body>(server: Server, deps: Deps, routes: KindRoutes<Body>): void {
  const { base, kind, bodySchema } = routes;
  const idSchema = z.intersection(z.object({ id: bodyIdSchema }), bodySchema);

  server.route({ method: "GET", path: `/${base}`, handler: (request, toolkit) => listLatest(deps, kind, request, toolkit) });
  server.route({ method: "GET", path: `/${base}/{id}`, handler: (request, toolkit) => getLatest(deps, kind, request, toolkit) });
  server.route({ method: "GET", path: `/${base}/{id}/versions`, handler: (request) => listVersions(deps, kind, request) });
  server.route({ method: "GET", path: `/${base}/{id}/versions/{hash}`, handler: (request, toolkit) => getVersion(deps, kind, request, toolkit) });
  server.route({ method: "POST", path: `/${base}`, handler: createHandler(deps, routes, idSchema) });
  server.route({ method: "PUT", path: `/${base}/{id}`, handler: putVersionHandler(deps, routes) });
  server.route({ method: "DELETE", path: `/${base}/{id}`, handler: archiveHandler(deps, kind, routes.guardArchive) });
}

// A repository's own version of a line (docs/api_sketch.md): the repository is one URL-encoded path segment, since its name holds slashes.
function registerRepoLineRoutes(server: Server, deps: Deps): void {
  const base = "/assembly-lines/{id}/repos/{repo}";

  server.route({ method: "PUT", path: base, handler: (request, toolkit) => putRepoLine(deps, request, toolkit) });
  server.route({ method: "GET", path: base, handler: async (request, toolkit) => (await deps.definitions.latest("repo_line", repoLineIdOf(request))) ?? notFound(toolkit, `no version of line "${request.params.id}" for "${request.params.repo}"`) });
  server.route({ method: "GET", path: `${base}/versions`, handler: async (request) => ({ items: await deps.definitions.versions("repo_line", repoLineIdOf(request)) }) });
  server.route({ method: "DELETE", path: base, handler: (request, toolkit) => archiveRepoLine(deps, request, toolkit) });
}

function repoLineIdOf(request: Request): string {
  return repoLineId(request.params.id as string, request.params.repo as string);
}

async function putRepoLine(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const { id, repo } = request.params as { id: string; repo: string };
  const detail = invalidBodyDetail("line", id);
  const parsed = parseBody(lineBodySchema, request.payload);

  if (repo.includes("@")) return badRequest(toolkit, `"${repo}" is not a repository name: it holds an @`);
  if (!parsed.success) return badRequest(toolkit, detail, parsed.errors);
  const problems = await validateLineBody(deps, parsed.value);

  if (problems.length > 0) return badRequest(toolkit, detail, problems);
  const floorWide = await deps.definitions.latest("line", id);

  if (!floorWide) return conflict(toolkit, `line "${id}" has no floor-wide version, so it cannot have one for "${repo}"`);

  return deps.definitions.put("repo_line", repoLineIdOf(request), parsed.value);
}

async function archiveRepoLine(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const { id, repo } = request.params as { id: string; repo: string };

  if (await deps.runs.hasOpenRunOfRepoLine(id, repo)) return conflict(toolkit, `line "${id}" has open runs for "${repo}"`);
  await deps.definitions.archive("repo_line", repoLineIdOf(request));

  return toolkit.response().code(HTTP_NO_CONTENT);
}

async function validateLineBody(deps: Deps, body: LineBody): Promise<string[]> {
  const stations = await deps.definitions.listLatest<StationBody>("station");
  const bodies = new Map(stations.map((row) => [row.id, row.body]));

  return validateLine(body, { stations: new Set(bodies.keys()), bodies });
}

async function listLatest(deps: Deps, kind: DefinitionKind, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(definitionsQuerySchema, request.query);

  if (!parsed.success) return badRequest(toolkit, "invalid query", parsed.errors);
  const name = typeof request.query.name === "string" ? request.query.name : undefined;

  return { items: await deps.definitions.listLatest(kind, name) };
}

async function getLatest(deps: Deps, kind: DefinitionKind, request: Request, toolkit: ResponseToolkit) {
  const row = await deps.definitions.latest(kind, request.params.id as string);

  return row ?? notFound(toolkit, `no ${kind} "${request.params.id}"`);
}

async function listVersions(deps: Deps, kind: DefinitionKind, request: Request) {
  return { items: await deps.definitions.versions(kind, request.params.id as string) };
}

async function getVersion(deps: Deps, kind: DefinitionKind, request: Request, toolkit: ResponseToolkit) {
  const row = await deps.definitions.byHash(kind, request.params.id as string, request.params.hash as string);

  return row ?? notFound(toolkit, `no ${kind} "${request.params.id}" at "${request.params.hash}"`);
}

function createHandler<Body>(deps: Deps, routes: KindRoutes<Body>, idSchema: ZodType<{ id: string } & Body>) {
  const { kind } = routes;

  return async (request: Request, toolkit: ResponseToolkit) => {
    const parsed = parseBody(idSchema, request.payload);
    const detail = invalidBodyDetail(kind, stringIdOf(request.payload));

    if (!parsed.success) return badRequest(toolkit, detail, parsed.errors);
    const { id, ...body } = parsed.value;
    const problems = await routes.semanticValidate?.(deps, body as Body);

    if (problems && problems.length > 0) return badRequest(toolkit, detail, problems);

    return toolkit.response(await putOf(deps, routes, id, body as Body)).code(HTTP_CREATED);
  };
}

function putVersionHandler<Body>(deps: Deps, routes: KindRoutes<Body>) {
  const { kind, bodySchema } = routes;

  return async (request: Request, toolkit: ResponseToolkit) => {
    const parsed = parseBody(bodySchema, request.payload);
    const detail = invalidBodyDetail(kind, request.params.id as string);

    if (!parsed.success) return badRequest(toolkit, detail, parsed.errors);
    const problems = await routes.semanticValidate?.(deps, parsed.value);

    if (problems && problems.length > 0) return badRequest(toolkit, detail, problems);

    return putOf(deps, routes, request.params.id as string, parsed.value);
  };
}

function invalidBodyDetail(kind: string, id?: string): string {
  return id === undefined ? `invalid ${kind} body` : `invalid ${kind} "${id}" body`;
}

function stringIdOf(payload: unknown): string | undefined {
  const id = z.object({ id: z.string() }).safeParse(payload);

  return id.success ? id.data.id : undefined;
}

// An agent definition is put through the clusters, which queue its new version to every cluster in the same transaction.
function putOf<Body>(deps: Deps, routes: KindRoutes<Body>, id: string, body: Body): Promise<PutResult> {
  return routes.put ? routes.put(deps, id, body) : deps.definitions.put(routes.kind, id, body);
}

function archiveHandler(deps: Deps, kind: DefinitionKind, guardArchive: KindRoutes<unknown>["guardArchive"]) {
  return async (request: Request, toolkit: ResponseToolkit) => {
    const id = request.params.id as string;
    const blocker = await guardArchive?.(deps, id);

    if (blocker) return conflict(toolkit, blocker);
    await deps.definitions.archive(kind, id);

    return toolkit.response().code(HTTP_NO_CONTENT);
  };
}

async function guardOpenRuns(deps: Deps, lineId: string): Promise<string | null> {
  const hasOpenRun = await deps.runs.hasOpenRun(lineId);

  return hasOpenRun ? `line "${lineId}" has open runs` : null;
}

async function guardStationsNaming(deps: Deps, agentDefinitionId: string): Promise<string | null> {
  const stations = await deps.definitions.listLatest<StationBody>("station");
  const holder = stations.find((station) => station.body.agentDefinition === agentDefinitionId);

  return holder ? `agent definition "${agentDefinitionId}" is named by station "${holder.id}"` : null;
}
