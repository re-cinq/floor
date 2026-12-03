import type { ServerResponse } from "node:http";
import { Refusal } from "@re-cinq/floor-assembly-lines";

export const SUCCESS = 200;
export const CREATED = 201;
const NO_CONTENT = 204;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const CONFLICT = 409;
const PAYLOAD_TOO_LARGE = 413;
const INTERNAL_SERVER_ERROR = 500;

interface Problem {
  status: number;
  title: string;
  detail: string;
  errors?: string[];
}

export function answerJson(response: ServerResponse, body: unknown, status = SUCCESS): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

export function answerNoContent(response: ServerResponse): void {
  response.writeHead(NO_CONTENT).end();
}

export const answerBadRequest = (response: ServerResponse, detail: string, errors?: string[]): void =>
  answerProblem(response, { status: BAD_REQUEST, title: "Bad Request", detail, errors });

export const answerUnauthorized = (response: ServerResponse): void =>
  answerProblem(response, { status: UNAUTHORIZED, title: "Unauthorized", detail: "missing or invalid bearer token" });

export const answerForbidden = (response: ServerResponse, detail: string): void => answerProblem(response, { status: FORBIDDEN, title: "Forbidden", detail });

export const answerNotFound = (response: ServerResponse, detail: string): void => answerProblem(response, { status: NOT_FOUND, title: "Not Found", detail });

export const noVisit = (visitId: string): string => `no visit "${visitId}"`;

export const answerConflict = (response: ServerResponse, detail: string): void => answerProblem(response, { status: CONFLICT, title: "Conflict", detail });

export function answerPayloadTooLarge(response: ServerResponse, limit: number): void {
  response.setHeader("Connection", "close");
  answerProblem(response, { status: PAYLOAD_TOO_LARGE, title: "Request Entity Too Large", detail: `Payload content length greater than maximum allowed: ${limit}` });
}

export const answerInternalError = (response: ServerResponse): void =>
  answerProblem(response, { status: INTERNAL_SERVER_ERROR, title: "Internal Server Error", detail: "An internal server error occurred" });

function answerProblem(response: ServerResponse, { status, title, detail, errors }: Problem): void {
  response.writeHead(status, { "Content-Type": "application/problem+json" });
  response.end(JSON.stringify({ type: "about:blank", title, status, detail, errors }));
}

export const answerRefusalWith =
  (response: ServerResponse, answer: (response: ServerResponse, detail: string) => void) =>
  (error: unknown): void => {
    if (!(error instanceof Refusal)) throw error;
    answer(response, error.message);
  };
