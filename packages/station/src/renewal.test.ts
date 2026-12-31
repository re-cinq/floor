import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { floorServer, listen, type EventAnswers, type Received, type ReportAnswer } from "./floor-server.fixtures.js";
import { Floor } from "./floor.js";
import { defineStation } from "./index.js";

const MS_PER_MINUTE = 60_000;
const reportAccepted = { status: 204, problem: {} };
const reportFailing = { status: 500, problem: { type: "about:blank", title: "Internal Server Error", status: 500 } };
const reportRefused = { status: 400, problem: { type: "about:blank", title: "Bad Request", status: 400 } };

describe("defineStation renewing the claim on event-1", () => {
  let floor: Server;
  let received: Received[];
  let errors: unknown[];
  let renewals: MockInstance<Floor["renew"]>;

  beforeEach(() => {
    received = [];
    errors = [];
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    renewals = vi.spyOn(Floor.prototype, "renew");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    floor.closeAllConnections();
    floor.close();
  });

  async function atWork(events: EventAnswers = {}, report: ReportAnswer = reportAccepted) {
    floor = floorServer(received, report, events);
    const floorUrl = await listen(floor);
    let enter = (): void => undefined;
    let finish = (): void => undefined;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });

    const handle = async () => {
      enter();
      await finished;

      return { outcome: "success" };
    };

    const station = defineStation("publisher", handle, { floorUrl, token: "service-token", start: false, onError: (error) => errors.push(error) });
    const working = station.once();

    await entered;

    return {
      finish: async (): Promise<void> => {
        finish();
        await working;
      },
    };
  }

  async function passMinutes(minutes: number): Promise<void> {
    for (let minute = 0; minute < minutes; minute++) {
      await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
      const { results } = renewals.mock;

      await Promise.allSettled(results.map((renewal) => renewal.value));
    }
  }

  function renewalsSent(): number {
    return received.filter((call) => call.path === "/events/event-1/renew").length;
  }

  function settlements(): string[] {
    return received.filter((call) => ["/events/event-1/ack", "/events/event-1/fail"].includes(call.path)).map((call) => {
      if (call.path === "/events/event-1/ack") return "ack";

      return (call.body as { permanent: boolean }).permanent ? "dead-letter" : "fail";
    });
  }

  it.each<[string, EventAnswers, ReportAnswer, string[]]>([
    ["acked", {}, reportAccepted, ["ack"]],
    ["failed because the report is answered 500", {}, reportFailing, ["fail"]],
    ["dead-lettered because the report is answered 400", {}, reportRefused, ["dead-letter"]],
    ["failed because the ack is answered 500", { ack: [500] }, reportAccepted, ["ack", "fail"]],
  ])("sends no renewal in the five minutes after event-1 is %s", async (label, events, report, settledBy) => {
    const work = await atWork(events, report);

    await passMinutes(2);
    await work.finish();
    const whileWorking = renewalsSent();

    await passMinutes(5);

    expect({ settled: settlements(), whileWorking, afterwards: renewalsSent() - whileWorking }).toEqual({ settled: settledBy, whileWorking: 2, afterwards: 0 });
  });

  it("tells onError once of a renewal answered 500 and renews again the next minute", async () => {
    const work = await atWork({ renew: [500] });

    await passMinutes(2);

    expect({ sent: renewalsSent(), errors }).toMatchObject({ sent: 2, errors: [{ name: "FloorProblem", status: 500, path: "/events/event-1/renew" }] });
    await work.finish();
  });

  it.each([
    ["409, the claim being lost", 409],
    ["404, the floor having no such route", 404],
  ])("sends one renewal in five minutes and no error when it is answered %s", async (label, status) => {
    const work = await atWork({ renew: [status] });

    await passMinutes(5);

    expect({ sent: renewalsSent(), errors }).toEqual({ sent: 1, errors: [] });
    await work.finish();
  });
});
