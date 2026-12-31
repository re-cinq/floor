// A floor over real HTTP holding dispatches for the station "publisher", keeping what each request sent.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

const dispatch = { attempts: 1, tags: ["station:publisher"], name: "station_run.dispatch" };
const brief = {
  runId: "run", lineId: "line", nodeId: "publish", iteration: 1,
  floorBaseUrl: "http://floor.test", token: "visit-token", settings: null,
  needs: [], produces: [], conversation: { mode: "new", save: false },
};

export interface Received {
  path: string;
  body: unknown;
  workerId: string | string[] | undefined;
}

export interface ReportAnswer {
  status: number;
  problem: Record<string, unknown>;
}

const NO_CONTENT = 204;
const UNPROCESSABLE = 422;
const accepted: ReportAnswer = { status: NO_CONTENT, problem: {} };

/** What to answer each request about a dispatch with, in turn; 204 once they are used up. A promised status holds the answer until it resolves. */
export type EventAnswers = Partial<Record<`event-${number}/${"renew" | "ack" | "fail"}`, (number | Promise<number>)[]>>;

export interface Dispatches {
  /** How many the claim hands out: event-1 for visit-1, event-2 for visit-2, and so on. */
  batch?: number;
  /** By visit id; a minute for a visit not named. */
  deadlineMinutes?: Record<string, number>;
  /** When given, every brief is answered 422 with this reason. */
  briefRefusal?: string;
}

export function floorServer(received: Received[], answer: ReportAnswer = accepted, events: EventAnswers = {}, { batch = 1, deadlineMinutes = {}, briefRefusal }: Dispatches = {}): Server {
  const scripted = new Map(Object.entries(events).map(([route, answers]) => [`/events/${route}`, [...(answers ?? [])]]));
  const claimed = [...Array(batch).keys()].map((index) => ({ ...dispatch, id: `event-${index + 1}`, payload: { visitId: `visit-${index + 1}` } }));

  return createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const path = request.url ?? "";
      const visitId = visitIdOf(path);

      received.push({ path, body, workerId: request.headers["x-worker-id"] });
      response.setHeader("content-type", path === "/events" ? "application/problem+json" : "application/json");
      if (path === "/events/claim") return response.end(JSON.stringify(claimed));
      if (visitId) return answerBrief(response, { visitId, deadlineMinutes, briefRefusal });
      if (path === "/events") return response.writeHead(answer.status).end(JSON.stringify(answer.problem));

      return answerNext(response, scripted.get(path));
    });
  });
}

function answerBrief(response: ServerResponse, asked: { visitId: string; deadlineMinutes: Record<string, number>; briefRefusal?: string }): ServerResponse {
  if (!asked.briefRefusal) return response.end(JSON.stringify(briefFor(asked.visitId, asked.deadlineMinutes)));

  return refuseBrief(response, asked.briefRefusal);
}

function refuseBrief(response: ServerResponse, detail: string): ServerResponse {
  response.setHeader("content-type", "application/problem+json");

  return response.writeHead(UNPROCESSABLE).end(JSON.stringify({ type: "about:blank", title: "Unprocessable Content", status: UNPROCESSABLE, detail }));
}

function visitIdOf(path: string): string | undefined {
  return /^\/station-runs\/(.+)\/brief$/.exec(path)?.[1];
}

function briefFor(visitId: string, deadlines: Record<string, number>) {
  return { ...brief, visitId, deadlineMinutes: deadlines[visitId] ?? 1 };
}

async function answerNext(response: ServerResponse, statuses: (number | Promise<number>)[] = []): Promise<ServerResponse> {
  const status = await (statuses.shift() ?? NO_CONTENT);

  if (status === NO_CONTENT) return response.writeHead(status).end();
  response.setHeader("content-type", "application/problem+json");

  return response.writeHead(status).end(JSON.stringify({ type: "about:blank", title: "Refused", status }));
}

/** The address the server answers on, once it listens. */
export async function listen(server: Server): Promise<string> {
  await new Promise<void>((listening) => server.listen(0, listening));

  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();

  return text ? JSON.parse(text) : undefined;
}
