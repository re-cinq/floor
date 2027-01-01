// The git credential broker (docs/api_sketch.md, "Station runs"): a pod's credential helper trades its visit token for a token for one repository the visit was given, minted when git asks.
import type { ResponseToolkit, Server } from "@hapi/hapi";
import { z } from "zod";
import { VISITS_TOO } from "../auth.js";
import type { Deps } from "../deps.js";
import { gitNeedFor, type GitNeed } from "../git-grant.js";
import { askProvider } from "../git-provider.js";
import { parseBody } from "../parse.js";
import { badGateway, badRequest, conflict, forbidden, notFound, unconfigured } from "../problem.js";
import { forOwnVisit, isUuid } from "./own-visit.js";
import { refusalOf } from "./sink.js";

const asked = z.object({ repo: z.string().min(1) });

type Refused = ReturnType<ResponseToolkit["response"]>;

interface Asking {
  visitId: string;
  body: unknown;
}

export function registerGitCredentialRoutes(server: Server, deps: Deps): void {
  server.route({
    method: "POST",
    path: "/station-runs/{id}/git-credential",
    options: { auth: VISITS_TOO },
    handler: forOwnVisit((visitId, request, toolkit) => (isUuid(visitId) ? gitCredential(deps, { visitId, body: request.payload }, toolkit) : notFound(toolkit, `nothing is at ${request.path}`))),
  });
}

async function gitCredential(deps: Deps, asking: Asking, toolkit: ResponseToolkit) {
  const { gitCredentialUrl: url, gitCredentialToken: token } = deps.config;

  if (!url || !token) return unconfigured(toolkit, "this floor has no git credential provider configured, so it has no credential to give");
  const needed = await neededBy(deps, asking, toolkit);

  if (!("need" in needed)) return needed;
  const { need, runId } = needed;
  const start = (await deps.runs.startOf(runId)) ?? { kind: "service" };
  const credential = await askProvider({ url, token }, need, { runId, visitId: asking.visitId, start }).catch(() => null);

  return credential ?? badGateway(toolkit, `the git credential provider gave no credential for "${need.repoUrl}"`);
}

interface Needed {
  need: GitNeed;
  runId: string;
}

async function neededBy(deps: Deps, asking: Asking, toolkit: ResponseToolkit): Promise<Needed | Refused> {
  const body = parseBody(asked, asking.body);

  if (!body.success) return badRequest(toolkit, "the request names no repository", body.errors);
  const found = await deps.briefs.briefFor(asking.visitId, deps.config.baseUrl);

  if (!found) return notFound(toolkit, `no station run "${asking.visitId}"`);
  const refusal = refusalOf(found);

  if (refusal) return conflict(toolkit, refusal);

  const need = gitNeedFor(found.needs, body.value.repo);

  return need ? { need, runId: found.visit.runId } : forbidden(toolkit, `station run "${asking.visitId}" was given no repository "${body.value.repo}"`);
}
