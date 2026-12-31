import type { Server } from "@hapi/hapi";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryStores } from "@floor/store";
import { memoryDeps, type Deps } from "../deps.js";
import { memoryConfig } from "../embed.js";
import { buildServer } from "../server.js";
import { workStarted } from "../test-fixtures.js";
import { SERVICE_TOKEN, VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";

interface Floor {
  server: () => Server;
  deps: () => Deps;
}

function setupMemoryServer(): Floor {
  let deps: Deps;
  let server: Server;

  beforeEach(async () => {
    deps = memoryDeps(createMemoryStores(), memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "bad-requests" }));
    server = await buildServer(deps, () => false);
  });
  afterEach(() => server.stop());

  return { server: () => server, deps: () => deps };
}

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const PAST_BIGINT = "99999999999999999999";
const BEFORE_EVERY_TIMESTAMP = "-100000-01-01T00:00:00Z";
const RECORDED_AT = new Date("2026-01-01T00:00:00Z");

interface Page {
  items?: unknown[];
  nextCursor: unknown;
}

describe.each([
  { backend: "postgres", setup: (): Floor => setupTestServer() },
  { backend: "memory", setup: setupMemoryServer },
])("a request the caller got wrong, on $backend", ({ setup }) => {
  const { server, deps } = setup();

  function get<T = Page>(url: string) {
    return injectJson<T>(server(), { method: "GET", url, headers: authHeaders() });
  }

  function post(url: string, payload?: object) {
    return injectJson(server(), { method: "POST", url, headers: authHeaders(), payload });
  }

  async function seeded(count: number, one: () => Promise<unknown>): Promise<void> {
    for (let index = 0; index < count; index++) await one();
  }

  const LISTS = [
    {
      list: "records",
      seed: async (count: number) => {
        const { visitId } = await workStarted(deps());

        await deps().records.append(visitId, Array.from({ length: count }, () => ({ kind: "log" as const, body: {}, occurredAt: RECORDED_AT })));

        return `/station-runs/${visitId}/records?kind=log`;
      },
    },
    {
      list: "assembly runs",
      seed: async (count: number) => {
        await workStarted(deps());
        await seeded(count - 1, () => deps().runs.start({ lineId: "line", repo: "r", startItems: {} }));

        return "/assembly-runs?open=true";
      },
    },
    {
      list: "events",
      seed: async (count: number) => {
        await seeded(count, () => deps().events.enqueue({ name: "note", payload: {} }));

        return "/events?name=note";
      },
    },
  ];

  async function pageAt(url: string) {
    const { statusCode, result } = await get(url);

    return { statusCode, count: result.items?.length, more: Boolean(result.nextCursor) };
  }

  describe.each(LISTS)("the list of $list", ({ seed }) => {
    it.each(["0", "-1", "1.5", "abc"])("answers the default page of 50 of 51 when limit=%s", async (limit) => {
      const url = await seed(51);

      expect(await pageAt(`${url}&limit=${limit}`)).toEqual({ statusCode: 200, count: 50, more: true });
    });

    it.each([
      { limit: "2", count: 2 },
      { limit: "1000", count: 200 },
    ])("answers $count of 201 when limit=$limit", async ({ limit, count }) => {
      const url = await seed(201);

      expect(await pageAt(`${url}&limit=${limit}`)).toEqual({ statusCode: 200, count, more: true });
    });
  });

  async function refusalOf(response: Promise<{ statusCode: number; result: unknown }>, field: string) {
    const { statusCode, result } = await response;

    return { statusCode, namesField: new RegExp(`\\b${field}\\b`).test(JSON.stringify(result)) };
  }

  const REFUSED = { statusCode: 400, namesField: true };

  it.each([
    { field: "run", url: "/station-runs?run=abc" },
    { field: "run", url: `/station-runs?run=${UNKNOWN_ID}&run=${UNKNOWN_ID}` },
    { field: "run", url: "/events?run=abc" },
    { field: "run", url: "/events?run=" },
    { field: "run", url: `/events?run=${UNKNOWN_ID}&run=${UNKNOWN_ID}` },
    { field: "since", url: "/events?since=abc" },
    { field: "since", url: "/events?since=" },
    { field: "since", url: "/events?since=1.5" },
    { field: "since", url: "/events?since=1&since=2" },
    { field: "since", url: "/events?since=9223372036854775808" },
    { field: "cursor", url: `/assembly-runs?open=true&cursor=${Buffer.from(`2026-99-99 00:00:00+00_${UNKNOWN_ID}`).toString("base64url")}` },
    { field: "cursor", url: "/assembly-runs?open=true&cursor=abc" },
    { field: "run", url: "/costs?run=abc&group=day" },
    { field: "run", url: "/costs?run=&group=day" },
    { field: "since", url: `/assembly-runs?since=${BEFORE_EVERY_TIMESTAMP}` },
    { field: "since", url: `/station-runs?run=${UNKNOWN_ID}&since=${BEFORE_EVERY_TIMESTAMP}` },
    { field: "since", url: `/costs?since=${BEFORE_EVERY_TIMESTAMP}&group=day` },
    { field: "until", url: `/costs?until=${BEFORE_EVERY_TIMESTAMP}&group=day` },
    { field: "name", url: "/events?name=a%00b" },
    { field: "name", url: "/stations?name=a%00b" },
  ])("answers 400 naming $field to GET $url", async ({ field, url }) => {
    expect(await refusalOf(get(url), field)).toEqual(REFUSED);
  });

  it.each(["1.5", "2147483648", "abc", "-1"])("answers 400 naming since to the records of a visit when since=%s", async (since) => {
    const { visitId } = await workStarted(deps());

    expect(await refusalOf(get(`/station-runs/${visitId}/records?kind=log&since=${since}`), "since")).toEqual(REFUSED);
  });

  it.each(["abc", ""])("answers 400 naming runId to a posted event with runId %j, and queues nothing", async (runId) => {
    const refusal = await refusalOf(post("/events", { name: "note", payload: {}, runId }), "runId");
    const queued = await get("/events?name=note");

    expect({ ...refusal, queued: queued.result.items }).toEqual({ ...REFUSED, queued: [] });
  });

  it.each([
    { field: "name", event: { name: "a\u0000b", payload: {} } },
    { field: "availableAt", event: { name: "note", payload: {}, availableAt: BEFORE_EVERY_TIMESTAMP } },
  ])("answers 400 naming $field to a posted event the database cannot hold", async ({ field, event }) => {
    expect(await refusalOf(post("/events", event), field)).toEqual(REFUSED);
  });

  async function statusOf(url: string, method: "GET" | "POST", payload?: object): Promise<number> {
    const { statusCode } = await injectJson(server(), { method, url, payload, headers: { ...authHeaders(), "x-worker-id": "worker-1" } });

    return statusCode;
  }

  it.each([
    { method: "GET" as const, url: `/events/${PAST_BIGINT}` },
    { method: "POST" as const, url: `/clusters/east/repository-secret-changes/${PAST_BIGINT}/settled` },
  ])("answers 404 to $method $url, an id past a bigint", async ({ method, url }) => {
    expect(await statusOf(url, method)).toEqual(404);
  });

  it.each([
    { action: "ack", payload: undefined },
    { action: "fail", payload: { error: "crashed", permanent: false } },
    { action: "renew", payload: undefined },
  ])("answers $action of an event id past a bigint as it answers $action of event abc", async ({ action, payload }) => {
    const past = await statusOf(`/events/${PAST_BIGINT}/${action}`, "POST", payload);

    expect(past).toEqual(await statusOf(`/events/abc/${action}`, "POST", payload));
  });

  it.each(["/events/abc", "/station-runs/abc", "/assembly-runs/abc"])("answers 404 to GET %s", async (url) => {
    expect((await get(url)).statusCode).toEqual(404);
  });

  it.each([
    { url: `/events?run=${UNKNOWN_ID}`, count: 0 },
    { url: `/station-runs?run=${UNKNOWN_ID}`, count: 0 },
    { url: "/events?since=0", count: 1 },
    { url: "/events?since=9223372036854775807", count: 0 },
    { url: "/events?station-run=abc", count: 0 },
  ])("answers 200 with $count items to GET $url", async ({ url, count }) => {
    await deps().events.enqueue({ name: "note", payload: {} });

    const { statusCode, result } = await get(url);

    expect({ statusCode, count: result.items?.length }).toEqual({ statusCode: 200, count });
  });

  it("answers the records from seq 3 of 3 when since=2", async () => {
    const { visitId } = await workStarted(deps());
    const record = { kind: "log" as const, body: {}, occurredAt: RECORDED_AT };
    await deps().records.append(visitId, [record, record, record]);

    const { result } = await get<{ items: { seq: number }[] }>(`/station-runs/${visitId}/records?kind=log&since=2`);

    expect(result.items.map(({ seq }) => seq)).toEqual([3]);
  });

  it.each([
    { named: "no runId", runId: undefined },
    { named: "a runId of no run", runId: UNKNOWN_ID },
  ])("answers 201 to a posted event with $named", async ({ runId }) => {
    expect((await post("/events", { name: "note", payload: {}, runId })).statusCode).toEqual(201);
  });
});
