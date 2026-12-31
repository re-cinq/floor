import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { defineStation, type Handle, type StationOptions } from "@re-cinq/floor-station";
import { SERVICE_TOKEN, setupTestServer } from "./test-server.js";

const STARTED_AT = new Date("2026-01-01T00:00:00Z");
const MS_PER_MINUTE = 60_000;

let floorNow = STARTED_AT;
let floorUrl = "";
let requests: MockInstance<typeof fetch>;

const { server, deps, loop } = setupTestServer({}, () => floorNow);

beforeAll(async () => {
  await server().start();
  floorUrl = `http://localhost:${server().info.port}`;
  deps().config.baseUrl = floorUrl;
});

beforeEach(() => {
  floorNow = STARTED_AT;
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  requests = vi.spyOn(globalThis, "fetch");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function pollBesideSixMinuteVisit(options: StationOptions = {}) {
  const slow = slowFirstHandler();
  const working = replica(slow.handle, options).once();

  await slow.entered;
  await passMinutesAnsweringRenewals(6);
  const takenBySecond = await replica(slow.handle).once();

  slow.finish();
  await working;

  return { handlerCalls: slow.calls(), takenBySecond, acked: await ackedDispatches() };
}

function replica(handle: Handle, options: StationOptions = {}) {
  return defineStation("close-issue", handle, { ...options, floorUrl, token: SERVICE_TOKEN, start: false });
}

async function dispatchVisits(count: number): Promise<void> {
  await deps().definitions.put("station", "close-issue", { kind: "service", outcomes: ["success"], needs: [], produces: [] });
  await deps().definitions.put("line", "issues", {
    entry: "work",
    exit: "done",
    args: {},
    nodes: [{ id: "work", station: "close-issue" }, { id: "done" }],
    edges: [{ from: "work", to: "done", on: "success" }],
  });
  await Promise.all(Array.from({ length: count }, () => deps().runs.start({ lineId: "issues", repo: "r", startItems: {} })));

  await loop().pass();
}

async function passMinutesAnsweringRenewals(minutes: number): Promise<void> {
  for (let minute = 0; minute < minutes; minute++) {
    floorNow = new Date(floorNow.getTime() + MS_PER_MINUTE);
    await vi.advanceTimersByTimeAsync(MS_PER_MINUTE);
    const { results } = requests.mock;

    await Promise.allSettled(results.map((request) => request.value));
  }
}

function slowFirstHandler() {
  const entered = gate();
  const finished = gate();
  let calls = 0;

  const handle: Handle = async () => {
    calls += 1;
    entered.open();

    if (calls === 1) await finished.opened;

    return { outcome: "success" };
  };

  return { handle, entered: entered.opened, finish: finished.open, calls: () => calls };
}

function gate() {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { open, opened };
}

async function ackedDispatches(): Promise<boolean[]> {
  const { items: dispatches } = await deps().events.feed({ name: "station_run.dispatch", limit: 2 });

  return dispatches.map((dispatch) => dispatch.ackedAt !== null);
}

describe("defineStation, two replicas of one station", () => {
  it("runs a six minute handler once and acks its dispatch while the other replica polls", async () => {
    await dispatchVisits(1);

    expect(await pollBesideSixMinuteVisit()).toEqual({ handlerCalls: 1, takenBySecond: 0, acked: [true] });
  });

  it("runs each of two claimed visits once when the first takes six minutes and the other replica polls", async () => {
    await dispatchVisits(2);

    expect(await pollBesideSixMinuteVisit({ claimLimit: 2 })).toEqual({ handlerCalls: 2, takenBySecond: 0, acked: [true, true] });
  });
});
