import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { floorServer, listen, type Received, type ReportAnswer } from "./floor-server.fixtures.js";
import { defineStation } from "./index.js";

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

    floor = floorServer(received, answer);
    const floorUrl = await listen(floor);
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
