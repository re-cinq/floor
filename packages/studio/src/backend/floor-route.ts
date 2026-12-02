import type { IncomingMessage, ServerResponse } from "node:http";
import { answerBadRequest, answerForbidden, answerNotFound } from "./floor-answers.js";
import { mayUse, type Credentials } from "./floor-credentials.js";

const SERVED_ROUTES = [
  "POST /events/claim",
  "POST /events/{id}/ack",
  "POST /events/{id}/fail",
  "POST /events",
  "GET /station-runs/{visit}/brief",
  "POST /station-runs/{visit}/records",
  "GET /blobs/{hash}",
  "POST /blobs",
  "POST /assembly-lines/{id}/start",
];

export interface Route {
  method: string;
  pattern: RegExp;
  visitsToo?: true;
  answer(request: IncomingMessage, response: ServerResponse, params: string[], credentials: Credentials): void | Promise<void>;
}

type VisitAnswer = (response: ServerResponse, floorVisitId: string) => void | Promise<void>;

export const forOwnVisit =
  (answer: VisitAnswer): Route["answer"] =>
  (request, response, [floorVisitId], credentials) =>
    credentials.kind === "visit" && credentials.visitId !== floorVisitId
      ? answerForbidden(response, "a visit token may only touch its own visit")
      : answer(response, floorVisitId);

export async function answerServed(routes: Route[], credentials: Credentials, request: IncomingMessage, response: ServerResponse): Promise<void> {
  for (const route of routes) {
    const match = matchOf(request, route);

    if (match && !mayUse(credentials, route)) return answerForbidden(response, "Insufficient scope");
    if (match) return answerDecoded(match, response, (params) => route.answer(request, response, params, credentials));
  }

  return answerNotFound(response, `the Studio test floor serves only what a station uses: ${SERVED_ROUTES.join(", ")}`);
}

/* v8 ignore next -- Node's server always sets url; the type allows undefined. */
const matchOf = (request: IncomingMessage, { method, pattern }: Route): RegExpExecArray | null => (request.method === method ? pattern.exec((request.url ?? "").replace(/\?.*/, "")) : null);

function answerDecoded(match: RegExpExecArray, response: ServerResponse, answer: (params: string[]) => void | Promise<void>): void | Promise<void> {
  const params = decodedParams(match);

  return params ? answer(params) : answerBadRequest(response, "Invalid request url");
}

function decodedParams(match: RegExpExecArray): string[] | undefined {
  try {
    return match.slice(1).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}
