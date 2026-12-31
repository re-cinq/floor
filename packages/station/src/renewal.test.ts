import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { floorServer, listen, type Dispatches, type EventAnswers, type Received, type ReportAnswer } from "./floor-server.fixtures.js";
import { Floor } from "./floor.js";
import { defineStation, type Handle } from "./index.js";

const MS_PER_MINUTE = 60_000;
const ONE_MS_DEADLINE = 1 / MS_PER_MINUTE;
const reportAccepted = { status: 204, problem: {} };
const reportFailing = { status: 500, problem: { type: "about:blank", title: "Internal Server Error", status: 500 } };
const reportRefused = { status: 400, problem: { type: "about:blank", title: "Bad Request", status: 400 } };

describe("defineStation renewing the claims on its batch", () => {
  let floor: Server;
  let received: Received[];
  let errors: unknown[];
  let handled: string[];
  let renewals: MockInstance<Floor["renew"]>;

  beforeEach(() => {
    received = [];
    errors = [];
    handled = [];
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    renewals = vi.spyOn(Floor.prototype, "renew");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    floor.closeAllConnections();
    floor.close();
  });

  async function atWork(events: EventAnswers = {}, report: ReportAnswer = reportAccepted, dispatches: Dispatches = {}) {
    floor = floorServer(received, report, events, dispatches);
    const floorUrl = await listen(floor);
    const [firstInHand, firstMayEnd, secondInHand, restMayEnd] = [gate(), gate(), gate(), gate()];

    const handle: Handle = async (brief, tools) => {
      handled.push(brief.visitId);
      if (dispatches.deadlineMinutes?.[brief.visitId]) await passed(tools.signal);
      const isFirst = handled.length === 1;

      (isFirst ? firstInHand : secondInHand).open();
      await (isFirst ? firstMayEnd : restMayEnd).opened;

      return { outcome: "success" };
    };

    const station = defineStation("publisher", handle, { floorUrl, token: "service-token", start: false, onError: (error) => errors.push(error) });
    const working = station.once();

    await firstInHand.opened;

    return {
      moveToSecond: async (): Promise<void> => {
        firstMayEnd.open();
        await secondInHand.opened;
      },
      finish: async (): Promise<void> => {
        firstMayEnd.open();
        restMayEnd.open();
        await working;
      },
    };
  }

  function gate() {
    let open = (): void => undefined;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });

    return { open, opened };
  }

  async function passMinutes(minutes: number): Promise<void> {
    for (let minute = 0; minute < minutes; minute++) {
      await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
      const { results } = renewals.mock;

      await Promise.allSettled(results.map((renewal) => renewal.value));
    }
  }

  function passed(deadline: AbortSignal): Promise<void> {
    if (deadline.aborted) return Promise.resolve();

    return new Promise((resolve) => deadline.addEventListener("abort", () => resolve()));
  }

  function renewalsSent(eventId = "event-1"): number {
    return received.filter((call) => call.path === `/events/${eventId}/renew`).length;
  }

  function requestsAbout(eventId: string): string[] {
    const prefix = `/events/${eventId}/`;

    return received.filter((call) => call.path.startsWith(prefix)).map((call) => call.path.replace(prefix, ""));
  }

  function messagesTold(): unknown[] {
    return errors.map((error) => (error instanceof Error ? error.message : error));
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
    ["failed because the ack is answered 500", { "event-1/ack": [500] }, reportAccepted, ["ack", "fail"]],
  ])("sends no renewal in the five minutes after event-1 is %s", async (label, events, report, settledBy) => {
    const work = await atWork(events, report);

    await passMinutes(2);
    await work.finish();
    const whileWorking = renewalsSent();

    await passMinutes(5);

    expect({ settled: settlements(), whileWorking, afterwards: renewalsSent() - whileWorking }).toEqual({ settled: settledBy, whileWorking: 2, afterwards: 0 });
  });

  it("tells onError once of a renewal answered 500 and renews again the next minute", async () => {
    const work = await atWork({ "event-1/renew": [500] });

    await passMinutes(2);

    expect({ sent: renewalsSent(), errors }).toMatchObject({ sent: 2, errors: [{ name: "FloorProblem", status: 500, path: "/events/event-1/renew" }] });
    await work.finish();
  });

  it("tells onError nothing of a renewal answered 404 and renews again the next minute", async () => {
    const work = await atWork({ "event-1/renew": [404] });

    await passMinutes(2);

    expect({ sent: renewalsSent(), errors }).toEqual({ sent: 2, errors: [] });
    await work.finish();
  });

  it("stops renewing event-1 and tells onError once, naming it, when its renewal is answered 409", async () => {
    const work = await atWork({ "event-1/renew": [409] });

    await passMinutes(5);

    expect({ sent: renewalsSent(), told: messagesTold() }).toEqual({ sent: 1, told: [expect.stringMatching(/event-1/)] });
    await work.finish();
  });

  it("tells onError nothing of a 409 to a renewal of event-1 still unanswered when event-1 was acked", async () => {
    const answer = gate();
    const work = await atWork({ "event-1/renew": [answer.opened.then(() => 409)] });

    await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
    await work.finish();
    answer.open();
    const { results } = renewals.mock;
    const renewed = await results[0]?.value;
    await new Promise(setImmediate);

    expect({ settled: settlements(), renewed, errors }).toEqual({ settled: ["ack"], renewed: false, errors: [] });
  });

  it("neither works event-2 nor asks for it again after a renewal while it waited was answered 409", async () => {
    const work = await atWork({ "event-2/renew": [409, 500] }, reportAccepted, { batch: 2 });

    await passMinutes(1);
    await work.finish();

    expect({ handled, aboutSecond: requestsAbout("event-2"), told: messagesTold() }).toEqual({ handled: ["visit-1"], aboutSecond: ["renew"], told: [expect.stringMatching(/event-2/)] });
  });

  it("sends no renewal for event-1 or the waiting event-2 once the deadline of visit-1 has passed with its handler still working", async () => {
    const work = await atWork({}, reportAccepted, { batch: 2, deadlineMinutes: { "visit-1": ONE_MS_DEADLINE } });

    await passMinutes(2);

    expect({ "event-1": renewalsSent("event-1"), "event-2": renewalsSent("event-2") }).toEqual({ "event-1": 0, "event-2": 0 });
    await work.finish();
  });

  it("renews event-2 twice in the two minutes its handler works after the deadline of visit-1 passed", async () => {
    const work = await atWork({}, reportAccepted, { batch: 2, deadlineMinutes: { "visit-1": ONE_MS_DEADLINE } });

    await work.moveToSecond();
    const beforehand = renewalsSent("event-2");

    await passMinutes(2);

    expect(renewalsSent("event-2") - beforehand).toBe(2);
    await work.finish();
  });

  it.each([
    ["does not work the waiting event-2 and tells onError once, naming it, when its renewal is answered 409", 409, { handled: ["visit-1"], aboutSecond: ["renew"], told: [expect.stringMatching(/event-2/)] }],
    ["works and acks the waiting event-2 when its renewal is answered 404", 404, { handled: ["visit-1", "visit-2"], aboutSecond: ["renew", "ack"], told: [] }],
    ["works and acks the waiting event-2 when its renewal is answered 500", 500, { handled: ["visit-1", "visit-2"], aboutSecond: ["renew", "ack"], told: [expect.any(String)] }],
  ])("%s", async (label, status, expected) => {
    const work = await atWork({ "event-2/renew": [status] }, reportAccepted, { batch: 2 });

    await work.finish();

    expect({ handled, aboutSecond: requestsAbout("event-2"), told: messagesTold() }).toEqual(expected);
  });
});
