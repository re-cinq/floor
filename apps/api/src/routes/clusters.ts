// The clusters a floor drives (docs/assembly_run_storage.md, "Distribution and presence"): a cluster-agent registers on start and every minute after, and a reader asks which clusters hold an agent definition's latest version.
import { createHash, randomBytes } from "node:crypto";
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { Refusal, mergeAgentSettings, type AgentDefinitionBody } from "@floor/store";
import { dispatchSettings, modelSecretKeyOf } from "../agent-config.js";
import { CLUSTERS_TOO, refusalForCluster, type Credentials } from "../auth.js";
import type { Deps } from "../deps.js";
import { HTTP_CREATED, HTTP_NO_CONTENT } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, conflict, forbidden, notFound } from "../problem.js";
import { createClusterSchema, pauseClusterSchema, registerClusterSchema, rotateClusterTokenSchema } from "../schemas.js";

const TOKEN_BYTES = 32;

export function registerClusterRoutes(server: Server, deps: Deps): void {
  server.route({ method: "POST", path: "/clusters", handler: (request, toolkit) => create(deps, request, toolkit) });
  server.route({ method: "PUT", path: "/clusters/{id}", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => register(deps, request, toolkit) });
  server.route({ method: "DELETE", path: "/clusters/{id}", handler: (request, toolkit) => remove(deps, request, toolkit) });
  server.route({ method: "GET", path: "/clusters", handler: () => deps.clusters.list() });
  server.route({ method: "PUT", path: "/clusters/{id}/paused", handler: (request, toolkit) => setPaused(deps, request, toolkit) });
  server.route({ method: "POST", path: "/clusters/{id}/token", handler: (request, toolkit) => rotateToken(deps, request, toolkit) });
  server.route({ method: "GET", path: "/agent-definitions/presence", handler: () => deps.clusters.presence() });
  server.route({ method: "GET", path: "/agent-definitions/{id}/clusters", handler: (request) => holdings(deps, request) });
  server.route({ method: "GET", path: "/agent-definitions/{id}/recipes", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => recipes(deps, request, toolkit) });
}

// The token is answered once; only its SHA-256 is kept.
async function create(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(createClusterSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid cluster", parsed.errors);
  const { id, tags } = parsed.value;
  const { token, hash } = mintToken();

  if (!(await deps.clusters.create(id, tags, hash))) return conflict(toolkit, `cluster "${id}" exists`);

  return toolkit.response({ token }).code(HTTP_CREATED);
}

async function rotateToken(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(rotateClusterTokenSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid token request", parsed.errors);
  const id = request.params.id as string;
  const { token, hash } = mintToken();

  const revokePrevious = parsed.value.revokePrevious === true;

  if (!(await deps.clusters.rotateToken(id, hash, { revokePrevious }))) return notFound(toolkit, `no cluster "${id}"`);
  // Whoever held the revoked token may have reported the sealing key: nothing is sealed for this cluster until its agent reports again with the new one.
  if (revokePrevious) await deps.repositorySecrets.unseal(id);

  return { token };
}

async function register(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(registerClusterSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid cluster", parsed.errors);
  const { tags, build, subsystem, models } = parsed.value;

  const credentials = request.auth.credentials as Credentials;
  const refusal = refusalForCluster(credentials, request.params.id as string, tags);

  if (refusal) return forbidden(toolkit, refusal);
  await deps.clusters.register(request.params.id as string, tags, { build, subsystem, models, byOwnToken: credentials.kind === "cluster" });

  return toolkit.response().code(HTTP_NO_CONTENT);
}

async function remove(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const id = request.params.id as string;

  if (!(await deps.clusters.remove(id))) return notFound(toolkit, `no cluster "${id}"`);
  await deps.repositorySecrets.forget(id);

  return toolkit.response().code(HTTP_NO_CONTENT);
}

async function setPaused(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const parsed = parseBody(pauseClusterSchema, request.payload);

  if (!parsed.success) return badRequest(toolkit, "invalid pause request", parsed.errors);
  const id = request.params.id as string;
  const known = await (parsed.value.paused ? deps.clusters.pause(id) : deps.clusters.resume(id));

  if (!known) return notFound(toolkit, `no cluster "${id}"`);

  return toolkit.response().code(HTTP_NO_CONTENT);
}

function mintToken(): { token: string; hash: string } {
  const token = randomBytes(TOKEN_BYTES).toString("hex");

  return { token, hash: createHash("sha256").update(token).digest("hex") };
}

async function holdings(deps: Deps, request: Request) {
  return { items: await deps.clusters.holdings(request.params.id as string) };
}

// The settings every visit of the latest version would be briefed with: the base, then each repository's variant merged over it, through the brief's own converter so a pushed recipe is the one a visit names.
async function recipes(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const id = request.params.id as string;
  const latest = await deps.definitions.latest<AgentDefinitionBody>("agent_definition", id);

  if (!latest) return notFound(toolkit, `no agent_definition "${id}"`);
  const { settings, variants } = latest.body;
  const resolved = [
    { variant: null, merged: settings },
    ...Object.entries(variants ?? {}).map(([repo, variant]) => ({ variant: repo, merged: mergeAgentSettings(settings, variant) })),
  ];

  try {
    return {
      id,
      hash: latest.hash,
      body: latest.body,
      floorBaseUrl: deps.config.baseUrl,
      recipes: resolved.map(({ variant, merged }) => ({ variant, settings: dispatchSettings(merged), modelSecretKey: modelSecretKeyOf(merged) })),
    };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;

    return conflict(toolkit, error.message);
  }
}
