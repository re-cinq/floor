// A floor over real HTTP holding one dispatch for the station "publisher", keeping what each request sent.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

const dispatch = { id: "event-1", attempts: 1, tags: ["station:publisher"], name: "station_run.dispatch", payload: { visitId: "visit-1" } };
const brief = {
  visitId: "visit-1", runId: "run", lineId: "line", nodeId: "publish", iteration: 1,
  floorBaseUrl: "http://floor.test", token: "visit-token", deadlineMinutes: 1, settings: null,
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
const accepted: ReportAnswer = { status: NO_CONTENT, problem: {} };

/** The statuses to answer each request about the dispatch with, in turn; 204 once they are used up. */
export type EventAnswers = Partial<Record<"renew" | "ack" | "fail", number[]>>;

export function floorServer(received: Received[], answer: ReportAnswer = accepted, events: EventAnswers = {}): Server {
  const scripted = new Map(Object.entries(events).map(([verb, statuses]) => [`/events/event-1/${verb}`, [...statuses]]));

  return createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const path = request.url ?? "";

      received.push({ path, body, workerId: request.headers["x-worker-id"] });
      response.setHeader("content-type", path === "/events" ? "application/problem+json" : "application/json");
      if (path === "/events/claim") return response.end(JSON.stringify([dispatch]));
      if (path === "/station-runs/visit-1/brief") return response.end(JSON.stringify(brief));
      if (path === "/events") return response.writeHead(answer.status).end(JSON.stringify(answer.problem));

      return answerNext(response, scripted.get(path));
    });
  });
}

function answerNext(response: ServerResponse, statuses: number[] = []): ServerResponse {
  const status = statuses.shift() ?? NO_CONTENT;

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
