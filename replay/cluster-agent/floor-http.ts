// The HTTP of the cluster agent's floor clients, put into the floor's own server, with a middleware a replay may stand in front of it.
import type { Server } from "@hapi/hapi";

export interface AgentRequest {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  body: string | undefined;
}

export type Send = (request: AgentRequest) => Promise<Response>;

/** Sees each request before the floor does: it may hold it, rewrite it, answer it itself or fail it. */
export type Intercept = (request: AgentRequest, send: Send) => Promise<Response>;

const NO_CONTENT = 204;

export const passThrough: Intercept = (request, send) => send(request);

export const isClaim = ({ path }: AgentRequest) => path === "/events/claim";
export const isRegistration = ({ method, path }: AgentRequest) => method === "PUT" && /^\/clusters\/[^/]+$/.test(path);
export const isBrief = ({ path }: AgentRequest) => path.endsWith("/brief");
export const isRecipes = ({ path }: AgentRequest) => path.endsWith("/recipes");

const empty = () => new Response(null, { status: NO_CONTENT });

/** The claim finds nothing, and the floor is not asked. */
export const claimingNothing: Intercept = async (request, send) => (isClaim(request) ? empty() : send(request));

/** The registration is taken as made, and the floor is not told. */
export const withholdingRegistration: Intercept = async (request, send) => (isRegistration(request) ? empty() : send(request));

/** The claim offers only those of the agent's tags that pass. */
export function offeringOnly(passes: (tag: string) => boolean): Intercept {
  return async (request, send) => {
    if (!isClaim(request)) return send(request);
    const claim = JSON.parse(request.body!) as { tags: string[] };

    return send({ ...request, body: JSON.stringify({ ...claim, tags: claim.tags.filter(passes) }) });
  };
}

/** The first of them sees the request first. */
export function chained(...intercepts: Intercept[]): Intercept {
  return intercepts.reduceRight<Intercept>((next, intercept) => (request, send) => intercept(request, (passed) => next(passed, send)), passThrough);
}

export function sendTo(server: Server): Send {
  return async ({ method, path, query, headers, body }) => {
    const answered = await server.inject({ method, url: `${path}${query}`, headers, payload: body });
    const payload = answered.statusCode === NO_CONTENT ? null : answered.payload;

    return new Response(payload, { status: answered.statusCode, headers: { "content-type": String(answered.headers["content-type"]) } });
  };
}

export function fetchThrough(server: Server, intercept: () => Intercept): typeof fetch {
  const send = sendTo(server);

  return async (input, init = {}) => {
    const { pathname, search } = new URL(String(input));
    const headers = Object.fromEntries(new Headers(init.headers));

    return intercept()({ method: init.method ?? "GET", path: pathname, query: search, headers, body: init.body as string | undefined }, send);
  };
}
