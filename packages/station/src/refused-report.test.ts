import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { defineStation } from "./index.js";

const dispatch = { id: "event-1", attempts: 1, tags: ["station:publisher"], name: "station_run.dispatch", payload: { visitId: "visit-1" } };
const brief = {
  visitId: "visit-1", runId: "run", lineId: "line", nodeId: "publish", iteration: 1,
  floorBaseUrl: "http://floor.test", token: "visit-token", deadlineMinutes: 1, settings: null,
  needs: [], produces: [], conversation: { mode: "new", save: false },
};

interface Received {
  path: string;
  body: unknown;
}

interface ReportAnswer {
  status: number;
  problem: Record<string, unknown>;
}

function floorRefusingReports(received: Received[], answer: ReportAnswer): Server {
  return createServer((request, response) => {
    void bodyOf(request).then((body) => {
      const path = request.url ?? "";

      received.push({ path, body });
      response.setHeader("content-type", path === "/events" ? "application/problem+json" : "application/json");
      if (path === "/events/claim") return response.end(JSON.stringify([dispatch]));
      if (path === "/station-runs/visit-1/brief") return response.end(JSON.stringify(brief));
      if (path === "/events") return response.writeHead(answer.status).end(JSON.stringify(answer.problem));

      return response.writeHead(204).end();
    });
  });
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();

  return text ? JSON.parse(text) : undefined;
}

const detail = "publish cannot report shipped: its station publisher has the outcomes success, failed";
const refusal = { status: 400, problem: { type: "about:blank", title: "Bad Request", status: 400, detail } };
const serverError = { status: 500, problem: { type: "about:blank", title: "Internal Server Error", status: 500, detail: "boom" } };
const noDetail = { status: 400, problem: { type: "about:blank", title: "Bad Request", status: 400 } };

describe("defineStation against a floor that refuses its report", () => {
  let floor: Server;

  afterEach(() => {
    floor.close();
  });

  async function failBodyWhenReportAnswered(answer: ReportAnswer): Promise<unknown> {
    const received: Received[] = [];

    floor = floorRefusingReports(received, answer);
    await new Promise<void>((listening) => floor.listen(0, listening));
    const floorUrl = `http://127.0.0.1:${(floor.address() as AddressInfo).port}`;
    const station = defineStation("publisher", async () => ({ outcome: "shipped" }), { floorUrl, token: "service-token", start: false, onError: () => undefined });

    await station.once();

    return received.find((call) => call.path === "/events/event-1/fail")?.body;
  }

  it("fails dispatch event-1 for good with the floor's reason when the floor refuses its report with 400", async () => {
    expect(await failBodyWhenReportAnswered(refusal)).toEqual({ error: detail, permanent: true });
  });

  it("fails dispatch event-1 to be tried again when the floor answers its report with 500", async () => {
    expect(await failBodyWhenReportAnswered(serverError)).toEqual({ error: "the floor refused POST /events with 500: boom", permanent: false });
  });

  it("fails dispatch event-1 for good with the floor's message when a 400 carries no detail", async () => {
    expect(await failBodyWhenReportAnswered(noDetail)).toEqual({ error: "the floor refused POST /events with 400: Bad Request", permanent: true });
  });
});
