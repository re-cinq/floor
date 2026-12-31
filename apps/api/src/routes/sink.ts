// What a running visit's executor calls (docs/api_sketch.md, "Station runs"): its structured brief and its event sink. A visit token reaches only its own visit, a cluster token only the brief of a dispatch it holds.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { Refusal, enforce, type AgentSettings, type DispatchBrief } from "@floor/store";
import type { BriefSettings, VisitBrief } from "@re-cinq/floor-contracts";
import { dispatchSettings, modelSecretKeyOf } from "../agent-config.js";
import { VISITS_AND_CLUSTERS_TOO, VISITS_TOO, type Credentials } from "../auth.js";
import { SIGNING_KEY_ENV } from "../gateway-keys.js";
import { LONGEST_LIFE_SECONDS, mintGatewayToken } from "../gateway-token.js";
import { declaresWrite } from "../git-grant.js";
import type { Deps } from "../deps.js";
import { Sink } from "../engine/sink.js";
import { HTTP_NO_CONTENT } from "../http-status.js";
import { conflict, forbidden, notFound, unprocessable } from "../problem.js";
import { refusalForUnheldDispatch } from "./cluster-claim.js";
import { forOwnVisit, isUuid } from "./own-visit.js";
import { repositorySecretName } from "../repository-secret.js";
import { mintVisitToken } from "../visit-token.js";

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const UNDATED_TOKEN_MINUTES = 60;
const BYTES_PER_KIB = 1024;
// The body is parsed before the handler runs, and parsed JSON takes many times its size in memory.
const MAX_SINK_MIB = 8;
const MAX_SINK_BYTES = MAX_SINK_MIB * BYTES_PER_KIB * BYTES_PER_KIB;

export function registerSinkRoutes(server: Server, deps: Deps): void {
  const sink = new Sink(deps);

  server.route({ method: "GET", path: "/station-runs/{id}/brief", options: { auth: VISITS_AND_CLUSTERS_TOO }, handler: forOwnVisit((visitId, request, toolkit) => briefForHolder(deps, visitId, request, toolkit)) });
  server.route({ method: "POST", path: "/station-runs/{id}/sink", options: { auth: VISITS_TOO, payload: { maxBytes: MAX_SINK_BYTES } }, handler: forOwnVisit((visitId, request, toolkit) => takeEvent(sink, { visitId, body: request.payload, path: request.path }, toolkit)) });
}

async function briefForHolder(deps: Deps, visitId: string, request: Request, toolkit: ResponseToolkit) {
  const unheld = await refusalForUnheldDispatch(deps, request.auth.credentials as Credentials, visitId);

  return unheld ? forbidden(toolkit, unheld) : brief(deps, visitId, request, toolkit);
}

async function brief(deps: Deps, visitId: string, request: Request, toolkit: ResponseToolkit) {
  if (!isUuid(visitId)) return notFound(toolkit, `nothing is at ${request.path}`);
  const found = await deps.briefs.briefFor(visitId, deps.config.baseUrl);

  if (!found) return notFound(toolkit, `no station run "${visitId}" to dispatch`);

  const refusal = refusalOf(found);

  if (refusal) return conflict(toolkit, refusal);

  try {
    return briefResponse(deps, found);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;

    return unprocessable(toolkit, error.message);
  }
}

export function refusalOf(found: DispatchBrief): string | null {
  if (found.visit.report) return `station run "${found.visit.id}" is already done`;
  if (found.runFinishedAt) return `run "${found.visit.runId}" has ended, so station run "${found.visit.id}" is not dispatched`;

  return null;
}

function briefResponse(deps: Deps, found: DispatchBrief): VisitBrief {
  enforce(deps.config.gitCredentialUrl || !declaresWrite(found.needs), "this floor has no git credential provider configured, so a git need cannot be granted write access");
  const now = deps.now();
  const deadline = found.visit.deadline ?? new Date(now.getTime() + UNDATED_TOKEN_MINUTES * MS_PER_MINUTE);
  const conversation = found.conversation;
  const settings = found.settings ? dispatchSettings(found.settings) : null;
  const covered = coveringFallback(deadline, found.settings);

  return {
    visitId: found.visit.id,
    runId: found.visit.runId,
    lineId: found.lineId,
    nodeId: found.visit.nodeId,
    iteration: found.visit.iteration,
    floorBaseUrl: deps.config.baseUrl,
    token: mintVisitToken(found.visit.id, covered, deps.config.visitTokenSecret),
    deadlineMinutes: Math.max(1, Math.ceil((deadline.getTime() - now.getTime()) / MS_PER_MINUTE)),
    settings,
    needs: found.needs,
    produces: found.produces,
    conversation: conversation.mode === "continue" ? { mode: "continue", sessionRef: conversation.visitId } : conversation,
    modelSecretKey: modelSecretKeyOf(found.settings),
    repositorySecret: repositorySecret(found, settings),
    serverTokens: serverTokens(deps, found, { settings, deadline: withinADay(covered, deadline, now), now }),
  };
}

// A fallback moves the deadline by timeoutMinutes, and the pod keeps the tokens it was briefed with.
function coveringFallback(deadline: Date, settings: AgentSettings | null): Date {
  if (!settings?.modelFallback) return deadline;

  return new Date(deadline.getTime() + settings.timeoutMinutes * MS_PER_MINUTE);
}

// The added time never takes a gateway token past its longest life; a deadline already past it is left to be refused.
function withinADay(covered: Date, deadline: Date, now: Date): Date {
  const latest = Math.max(deadline.getTime(), now.getTime() + LONGEST_LIFE_SECONDS * MS_PER_SECOND);

  return new Date(Math.min(covered.getTime(), latest));
}

// The Secret the definition's secrets are read from: the repository's, and none other. Undefined when the definition names no secrets, so the brief of every other visit is what it was.
function repositorySecret(found: DispatchBrief, settings: BriefSettings | null): string | undefined {
  const named = settings?.secrets ?? [];

  if (named.length === 0) return undefined;
  enforce(found.repo, `the agent definition names the secret "${named[0]!.name}", and run "${found.visit.runId}" has no repository whose Secret it could be read from`);

  return repositorySecretName(found.repo);
}

// One gateway token for each MCP server that asks for one, by the server's name; undefined when none does, so the brief of every other visit is what it was.
function serverTokens(deps: Deps, found: DispatchBrief, visit: { settings: BriefSettings | null; deadline: Date; now: Date }): Record<string, string> | undefined {
  const asking = (visit.settings?.mcpServers ?? []).flatMap((server) => (server.visitToken ? [{ name: server.name, ...server.visitToken }] : []));

  if (asking.length === 0) return undefined;
  const { baseUrl, gatewayKeys } = deps.config;

  enforce(gatewayKeys.signing, `MCP server "${asking[0]!.name}" asks for a gateway token, and this floor has no key to sign one with: set ${SIGNING_KEY_ENV}`);
  const ask = { issuer: baseUrl, visitId: found.visit.id, runId: found.visit.runId, repo: found.repo, deadline: visit.deadline, now: visit.now };

  return Object.fromEntries(asking.map(({ name, audience, scopes }) => [name, mintGatewayToken({ ...ask, audience, scopes }, gatewayKeys.signing!)]));
}

async function takeEvent(sink: Sink, posted: { visitId: string; body: unknown; path: string }, toolkit: ResponseToolkit) {
  if (!isUuid(posted.visitId)) return notFound(toolkit, `nothing is at ${posted.path}`);

  try {
    await sink.take(posted.visitId, posted.body);

    return toolkit.response().code(HTTP_NO_CONTENT);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;

    return conflict(toolkit, error.message);
  }
}
