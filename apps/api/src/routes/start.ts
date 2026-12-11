// POST /assembly-lines/:id/start (docs/api_sketch.md): joins an already-open run on the same subject instead of starting a second one.
import type { ResponseToolkit, Server } from "@hapi/hapi";
import { InvalidStart, withLineScope, type StartRunInput } from "@floor/store";
import { VISITS_TOO, type Credentials } from "../auth.js";
import type { Deps } from "../deps.js";
import { HTTP_CREATED, HTTP_OK } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, conflict, forbidden, notFound } from "../problem.js";
import { startRunSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { isUuid } from "./own-visit.js";

type Refused = ReturnType<ResponseToolkit["response"]>;

/** The run whose visit asks, for a start a visit makes; nothing for a start a service makes. */
interface Starter {
  startedByRun?: string;
}

export function registerStartRoute(server: Server, deps: Deps): void {
  server.route({
    method: "POST",
    path: "/assembly-lines/{id}/start",
    options: { auth: VISITS_TOO },
    handler: async (request, toolkit) => {
      const parsed = parseBody(startRunSchema, request.payload);

      if (!parsed.success) return badRequest(toolkit, "invalid start request", parsed.errors);
      const starter = await starterOf(deps, request.auth.credentials as Credentials, toolkit);

      if (!isStarter(starter)) return starter;

      return started(deps, { lineId: request.params.id as string, ...parsed.value, ...starter }, toolkit);
    },
  });
}

async function started(deps: Deps, input: StartRunInput, toolkit: ResponseToolkit) {
  try {
    const result = await deps.runs.start(input);
    const [run] = await withLineScope(deps.definitions, [result.run]);

    return toolkit.response({ ...result, run }).code(result.joined ? HTTP_OK : HTTP_CREATED);
  } catch (error) {
    if (error instanceof InvalidStart) return badRequest(toolkit, "invalid start request", error.problems);

    return badRequest(toolkit, error instanceof Error ? error.message : "could not start the run");
  }
}

// Who starts the run is read from the token alone, never from the body: a service names no run, and a visit names its own. An agent's visit starts nothing, because its token is held in a pod.
async function starterOf(deps: Deps, credentials: Credentials, toolkit: ResponseToolkit): Promise<Starter | Refused> {
  if (credentials.kind !== "visit") return {};
  const visit = isUuid(credentials.visitId) ? await deps.runs.visit(credentials.visitId) : null;

  if (!visit) return notFound(toolkit, `no station run "${credentials.visitId}"`);
  if (visit.report) return conflict(toolkit, `station run "${visit.id}" is already done, so it starts no run`);
  if (visit.agentDefinitionHash !== null) return forbidden(toolkit, "an agent's visit starts no run");

  return { startedByRun: visit.runId };
}

function isStarter(starter: Starter | Refused): starter is Starter {
  return !("statusCode" in starter);
}
