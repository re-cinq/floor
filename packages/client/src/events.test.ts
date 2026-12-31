import { describe, expect, it } from "vitest";
import { eventsApi, type EventsApi } from "./events.js";
import { reach } from "./send.js";
import { serviceToken } from "./tokens.js";

const json = (body: string): Response => new Response(body, { status: 200, headers: { "content-type": "application/json" } });

function claimAnswered(response: Response): Promise<unknown> {
  const fetchFn = (async () => response) as unknown as typeof fetch;

  return eventsApi(reach("http://floor.test", serviceToken("service-token"), { fetchFn })).claim({ tags: ["agent"], limit: 4 });
}

describe("events.claim", () => {
  it.each(["{}", '"text"', "5", "[{}]", "[5]", "[null]", '[{"id":"e1"}]', '[{"name":"station_run.dispatch"}]'])("rejects an answer of %s as not a list of events", async (body) => {
    await expect(claimAnswered(json(body))).rejects.toThrow(new Error("the floor answered POST /events/claim with something that is not a list of events"));
  });

  const dispatch = { id: "e1", name: "station_run.dispatch", tags: ["agent"], attempts: 1, payload: { visitId: "v1" } };

  it.each([
    ["200 holding []", json("[]"), []],
    ["200 with an empty body", new Response("", { status: 200 }), []],
    ["204", new Response(null, { status: 204 }), []],
    ["200 holding one dispatch", json(JSON.stringify([dispatch])), [dispatch]],
  ])("gives the list for an answer of %s", async (label, response, expected) => {
    expect(await claimAnswered(response)).toEqual(expected);
  });

  it("sends x-floor-cluster when a cluster is given and leaves it out when omitted", async () => {
    const callsSeen: { url: string; headers: Record<string, string> }[] = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      callsSeen.push({ url, headers: (init.headers ?? {}) as Record<string, string> });

      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const api = eventsApi(reach("http://floor.test", serviceToken("service-token"), { fetchFn }));

    await api.claim({ tags: ["agent"], limit: 4 }, "east");
    await api.claim({ tags: ["agent"], limit: 4 });

    expect(callsSeen).toEqual([
      {
        url: "http://floor.test/events/claim",
        headers: { authorization: "Bearer service-token", "content-type": "application/json", "x-floor-cluster": "east" },
      },
      {
        url: "http://floor.test/events/claim",
        headers: { authorization: "Bearer service-token", "content-type": "application/json" },
      },
    ]);
  });
});

describe("events.feed", () => {
  it("asks the floor with query station-run=visit-1 for the station run filter", async () => {
    const asked: string[] = [];
    const fetchFn = (async (url: string) => {
      asked.push(url);

      return new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;

    await eventsApi(reach("http://floor.test", serviceToken("service-token"), { fetchFn })).feed({ stationRun: "visit-1" });

    expect(asked).toEqual(["http://floor.test/events?station-run=visit-1"]);
  });
});

describe("events.renew", () => {
  const renewal = (options: { fetchFn: typeof fetch; timeoutMs?: number }): Promise<boolean> =>
    eventsApi(reach("http://floor.test", serviceToken("service-token"), options)).renew("7", "worker-1");
  const answering = (response: Response): typeof fetch => (async () => response) as unknown as typeof fetch;
  const refusal = (status: number): Response =>
    new Response(JSON.stringify({ type: "about:blank", title: "refused", status }), { status, headers: { "content-type": "application/problem+json" } });

  it("resolves to false when the floor answers 409 to worker-1 renewing event 7", async () => {
    const asked: { url: string; method: string | undefined; worker: string | undefined }[] = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      asked.push({ url, method: init.method, worker: (init.headers as Record<string, string>)["x-worker-id"] });

      return refusal(409);
    }) as unknown as typeof fetch;

    const renewed = await renewal({ fetchFn });

    expect({ renewed, asked }).toEqual({ renewed: false, asked: [{ url: "http://floor.test/events/7/renew", method: "POST", worker: "worker-1" }] });
  });

  it("resolves to true when the floor answers 204 to worker-1 renewing event 7", async () => {
    await expect(renewal({ fetchFn: answering(new Response(null, { status: 204 })) })).resolves.toBe(true);
  });

  it.each([401, 404, 500])("rejects with a FloorProblem carrying the status when the floor answers %i", async (status) => {
    await expect(renewal({ fetchFn: answering(refusal(status)) })).rejects.toMatchObject({ name: "FloorProblem", status, method: "POST", path: "/events/7/renew" });
  });

  it("rejects with a TimeoutError when the floor does not answer within 10 ms", async () => {
    const fetchFn = ((url: string, init: RequestInit = {}) =>
      new Promise<Response>((resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;

    await expect(renewal({ fetchFn, timeoutMs: 10 })).rejects.toMatchObject({ name: "TimeoutError" });
  });
});

describe("events x-worker-id header", () => {
  type Call = (api: EventsApi) => Promise<unknown>;

  async function headersSent(call: Call): Promise<Record<string, string>[]> {
    const sent: Record<string, string>[] = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      sent.push(init.headers as Record<string, string>);

      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;

    await call(eventsApi(reach("http://floor.test", serviceToken("service-token"), { fetchFn })));

    return sent;
  }

  it.each<[string, Call, Record<string, string>]>([
    ["claim for cluster east", (api) => api.claim({ tags: ["agent"], limit: 4 }, "east", "worker-1"), { "x-floor-cluster": "east", "x-worker-id": "worker-1" }],
    ["ack of event 7", (api) => api.ack("7", "worker-1"), { "x-worker-id": "worker-1" }],
    ["fail of event 7", (api) => api.fail("7", "boom", "worker-1"), { "x-worker-id": "worker-1" }],
    ["deadLetter of event 7", (api) => api.deadLetter("7", "boom", "worker-1"), { "x-worker-id": "worker-1" }],
    ["ack of event 7 for cluster east", (api) => api.ack("7", "worker-1", "east"), { "x-floor-cluster": "east", "x-worker-id": "worker-1" }],
    ["fail of event 7 for cluster east", (api) => api.fail("7", "boom", "worker-1", "east"), { "x-floor-cluster": "east", "x-worker-id": "worker-1" }],
    ["deadLetter of event 7 for cluster east", (api) => api.deadLetter("7", "boom", "worker-1", "east"), { "x-floor-cluster": "east", "x-worker-id": "worker-1" }],
  ])("sends x-worker-id worker-1 on the %s when given worker-1", async (label, call, expected) => {
    expect(await headersSent(call)).toMatchObject([expected]);
  });

  it.each<{ operation: string; call: Call }>([
    { operation: "ack of event 7", call: (api) => api.ack("7", undefined, "east") },
    { operation: "fail of event 7", call: (api) => api.fail("7", "boom", undefined, "east") },
    { operation: "deadLetter of event 7", call: (api) => api.deadLetter("7", "boom", undefined, "east") },
  ])("sends x-floor-cluster east without x-worker-id on the $operation when only cluster east is named", async ({ call }) => {
    const sent = await headersSent(call);

    expect(sent.map((headers) => ({ cluster: headers["x-floor-cluster"], hasWorker: "x-worker-id" in headers }))).toEqual([
      { cluster: "east", hasWorker: false },
    ]);
  });

  it("sends an empty x-worker-id header on the ack of event 7 when the worker id is empty", async () => {
    expect(await headersSent((api) => api.ack("7", ""))).toMatchObject([{ "x-worker-id": "" }]);
  });

  it.each<[string, Call]>([
    ["claim", (api) => api.claim({ tags: ["agent"], limit: 4 })],
    ["ack of event 7", (api) => api.ack("7")],
    ["fail of event 7", (api) => api.fail("7", "boom")],
    ["deadLetter of event 7", (api) => api.deadLetter("7", "boom")],
  ])("leaves the x-worker-id and x-floor-cluster headers out of the %s when neither is named", async (label, call) => {
    const sent = await headersSent(call);

    expect(sent.map((headers) => ({ hasWorker: "x-worker-id" in headers, hasCluster: "x-floor-cluster" in headers }))).toEqual([
      { hasWorker: false, hasCluster: false },
    ]);
  });
});
