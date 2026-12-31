import { createVisitClient, visitToken } from "@re-cinq/floor-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tickDispatcherUntilIdle, workStarted } from "../test-fixtures.js";
import { authHeaders, injectJson, VISIT_TOKEN_SECRET } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";
import { openMemoryFloor, openPostgresFloor, type FloorHarness } from "./metrics-floor.fixtures.js";

const FAR_DEADLINE = new Date("2030-01-01T00:00:00Z");
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const NEXT_TICK_KEY = "schedule:nightly:2026-01-03T00:00:00.000Z";

interface Caller {
  headers: Record<string, string>;
  name: string;
  payload: Record<string, unknown>;
  visitId: string;
}

interface VisitPair {
  own: string;
  other: string;
}

interface Posted {
  status: number;
  detail?: string;
  dedupeKey?: string | null;
}

let floor: FloorHarness;

async function post(headers: Record<string, string>, event: { name: string; payload: Record<string, unknown>; dedupeKey?: string }): Promise<Posted> {
  const response = await injectJson<{ detail?: string; dedupeKey?: string | null }>(floor.server, { method: "POST", url: "/events", headers, payload: event });

  return { status: response.statusCode, detail: response.result.detail, dedupeKey: response.result.dedupeKey };
}

async function queuedKeys(name: string): Promise<(string | null)[]> {
  const { events } = floor.deps;
  const page = await events.feed({ name, limit: 50 });

  return page.items.map((event) => event.dedupeKey);
}

function visitBearer(visitId: string): Record<string, string> {
  return bearer(mintVisitToken(visitId, FAR_DEADLINE, VISIT_TOKEN_SECRET));
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

function reportOf(visitId: string) {
  return { name: "station_run.reported", payload: { visitId, report: { outcome: "success" } } };
}

async function serviceCaller(): Promise<Caller> {
  const { visitId } = await workStarted(floor.deps);

  return { headers: authHeaders(), name: "manual.tick", payload: {}, visitId };
}

async function visitCaller(): Promise<Caller> {
  const { visitId } = await workStarted(floor.deps);

  return { headers: visitBearer(visitId), ...reportOf(visitId), visitId };
}

async function clusterCaller(): Promise<Caller> {
  const { visitId } = await workStarted(floor.deps);
  const created = await injectJson<{ token: string }>(floor.server, { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: "east", tags: ["kind:agent"] } });
  const payload = { clusterId: "east", definitionId: "reviewer", body: {} };

  return { headers: bearer(created.result.token), name: "agent_definition.reported", payload, visitId };
}

const reservedKeys = [
  { prefix: "schedule:", keyOf: () => NEXT_TICK_KEY },
  { prefix: "station_run.", keyOf: (visitId: string) => `station_run.abort:${visitId}` },
  { prefix: "internal.", keyOf: (visitId: string) => `internal.cost.missing:${visitId}` },
];

const callers = [
  { caller: "the service token", open: serviceCaller },
  { caller: "a visit token", open: visitCaller },
  { caller: "a cluster token", open: clusterCaller },
];

const reservedPosts = reservedKeys.flatMap((reserved) => callers.map((caller) => ({ ...reserved, ...caller })));

describe.each([
  { store: "memory", openFloor: openMemoryFloor },
  { store: "Postgres", openFloor: openPostgresFloor },
])("POST /events dedupeKey on the $store store", ({ openFloor }) => {
  beforeEach(async () => {
    floor = await openFloor();
  });

  afterEach(async () => {
    await floor.close();
  });

  it.each(reservedPosts)("answers 400 and queues nothing for a $prefix key posted by $caller", async ({ prefix, keyOf, open }) => {
    const { headers, name, payload, visitId } = await open();
    const refusal = await post(headers, { name, payload, dedupeKey: keyOf(visitId) });

    expect({ ...refusal, queued: await queuedKeys(name) }).toMatchObject({ status: 400, detail: expect.stringContaining(prefix), queued: [] });
  });

  it.each([
    { caller: "the service token", headersOf: () => authHeaders(), keyOf: (keys: VisitPair) => `station_run.reported:${keys.other}` },
    { caller: "a visit token", headersOf: visitBearer, keyOf: (keys: VisitPair) => `station_run.reported:${keys.other}` },
    { caller: "the service token with a suffix", headersOf: () => authHeaders(), keyOf: (keys: VisitPair) => `station_run.reported:${keys.own}:again` },
  ])("answers 400 and queues nothing for a report keyed for another than its visit, posted by $caller", async ({ headersOf, keyOf }) => {
    const [own, other] = [await workStarted(floor.deps), await workStarted(floor.deps)];
    const refusal = await post(headersOf(own.visitId), { ...reportOf(own.visitId), dedupeKey: keyOf({ own: own.visitId, other: other.visitId }) });

    expect({ ...refusal, queued: await queuedKeys("station_run.reported") }).toMatchObject({ status: 400, detail: expect.stringContaining("station_run."), queued: [] });
  });

  it("queues the client's report after a manual.tick under station_run.reported:<visit> was refused with 400", async () => {
    const { visitId } = await workStarted(floor.deps);
    const key = `station_run.reported:${visitId}`;
    const squatter = await post(authHeaders(), { name: "manual.tick", payload: {}, dedupeKey: key });
    const { server } = floor;
    await server.start();
    const token = visitToken(mintVisitToken(visitId, FAR_DEADLINE, VISIT_TOKEN_SECRET));
    await createVisitClient({ url: server.info.uri, token, visitId }).report({ worker: "station:work", report: { outcome: "success" } });

    expect({ status: squatter.status, ticks: await queuedKeys("manual.tick"), reports: await queuedKeys("station_run.reported") }).toEqual({ status: 400, ticks: [], reports: [key] });
  });

  it("answers 400 and queues nothing for a manual.tick naming the visit under station_run.reported:<that visit>", async () => {
    const { visitId } = await workStarted(floor.deps);
    const refusal = await post(authHeaders(), { name: "manual.tick", payload: { visitId }, dedupeKey: `station_run.reported:${visitId}` });

    expect({ ...refusal, queued: await queuedKeys("manual.tick") }).toMatchObject({ status: 400, detail: expect.stringContaining("station_run."), queued: [] });
  });

  it("keeps the schedule nightly pending for 3 January after a report keyed as that tick was refused with 400", async () => {
    const { schedules } = floor.deps;
    await schedules.put("nightly", { cron: "0 0 * * *", payload: {} });
    const { visitId } = await workStarted(floor.deps);
    const squatter = await post(visitBearer(visitId), { ...reportOf(visitId), dedupeKey: NEXT_TICK_KEY });
    floor.setTime(ONE_DAY_MS);
    await tickDispatcherUntilIdle(floor.deps);
    const pending = await schedules.pending("nightly");

    expect({ status: squatter.status, pendingKey: pending?.dedupeKey }).toEqual({ status: 400, pendingKey: NEXT_TICK_KEY });
  });

  it.each(["scheduled:x", "my-key", "my-schedule:x", "station_run:x", "internal:x"])("answers 201 and queues manual.tick under the key %s", async (dedupeKey) => {
    const accepted = await post(authHeaders(), { name: "manual.tick", payload: {}, dedupeKey });

    expect({ ...accepted, queued: await queuedKeys("manual.tick") }).toEqual({ status: 201, dedupeKey, queued: [dedupeKey] });
  });

  it("answers 201 and queues manual.tick posted with no key", async () => {
    const accepted = await post(authHeaders(), { name: "manual.tick", payload: {} });

    expect({ ...accepted, queued: await queuedKeys("manual.tick") }).toEqual({ status: 201, dedupeKey: null, queued: [null] });
  });

  it.each([
    { keyed: "its visit's report key", keyOf: (visitId: string) => `station_run.reported:${visitId}` },
    { keyed: "a key of its own", keyOf: () => "my-key" },
    { keyed: "no key", keyOf: () => undefined },
  ])("answers 201 and queues the visit token's report under $keyed", async ({ keyOf }) => {
    const { visitId } = await workStarted(floor.deps);
    const dedupeKey = keyOf(visitId);
    const accepted = await post(visitBearer(visitId), { ...reportOf(visitId), dedupeKey });

    expect({ ...accepted, queued: await queuedKeys("station_run.reported") }).toEqual({ status: 201, dedupeKey: dedupeKey ?? null, queued: [dedupeKey ?? null] });
  });
});
