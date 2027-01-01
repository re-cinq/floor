import { describe, expect, it } from "vitest";
import { EventStore } from "@floor/store";
import { mintVisitToken } from "../visit-token.js";
import { VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, pool } = setupTestServer();
const BEFORE_STALE = new Date("2025-12-31T23:54:00Z");

function workerHeaders(worker: string): Record<string, string> {
  return { ...authHeaders(), "x-worker-id": worker };
}

const FOUR_MINUTES_AGO = new Date("2025-12-31T23:56:00Z");
const TWO_MINUTES_AHEAD = new Date("2026-01-01T00:02:00Z");
const VISIT_DEADLINE = new Date("2026-01-01T01:00:00Z");

function eventsAt(instant: Date): EventStore {
  return new EventStore({ connection: pool(), now: () => instant });
}

async function enqueueClaimedAt(worker: string, instant: Date): Promise<string> {
  const events = eventsAt(instant);
  const { id } = await events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });

  await events.claim({ names: ["station_run.dispatch"], limit: 1, claimedBy: worker });

  return id;
}

function enqueueClaimedSixMinutesAgo(worker: string): Promise<string> {
  return enqueueClaimedAt(worker, BEFORE_STALE);
}

async function clusterHeaders(): Promise<Record<string, string>> {
  const created = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: "east", tags: [] } });

  return { authorization: `Bearer ${created.result.token}` };
}

describe("POST /events/:id/renew", () => {
  it("answers 409 to worker-a once worker-b has taken over its six minute old claim", async () => {
    const id = await enqueueClaimedSixMinutesAgo("worker-a");
    const takeover = await injectJson<{ id: string }[]>(server(), { method: "POST", url: "/events/claim", headers: workerHeaders("worker-b"), payload: { tags: [], limit: 1 } });

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/renew`, headers: workerHeaders("worker-a") });

    expect({ takenOver: takeover.result.map((event) => event.id), statusCode: response.statusCode, body: response.result }).toMatchObject({
      takenOver: [id],
      statusCode: 409,
      body: { type: "about:blank", title: "Conflict", status: 409 },
    });
  });

  it("answers 204 to worker-a and keeps its four minute old claim from worker-b two minutes later", async () => {
    const id = await enqueueClaimedAt("worker-a", FOUR_MINUTES_AGO);

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/renew`, headers: workerHeaders("worker-a") });
    const takenOver = await eventsAt(TWO_MINUTES_AHEAD).claim({ names: ["station_run.dispatch"], limit: 1, claimedBy: "worker-b" });

    expect({ statusCode: response.statusCode, takenOver }).toEqual({ statusCode: 204, takenOver: [] });
  });

  it('answers 404 to a renewal of event "abc", which is no id', async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events/abc/renew", headers: workerHeaders("worker-a") });

    expect(response.statusCode).toBe(404);
  });

  it.each([
    { caller: "no token", statusCode: 401, credentials: async () => ({}) },
    { caller: "a made-up token", statusCode: 401, credentials: async () => ({ authorization: "Bearer made-up-token" }) },
    { caller: "a visit token", statusCode: 403, credentials: async () => ({ authorization: `Bearer ${mintVisitToken("v1", VISIT_DEADLINE, VISIT_TOKEN_SECRET)}` }) },
    { caller: "a cluster token", statusCode: 403, credentials: clusterHeaders },
  ])("answers $statusCode to a renewal with $caller", async ({ statusCode, credentials }) => {
    const id = await enqueueClaimedSixMinutesAgo("worker-a");
    const headers = { ...(await credentials()), "x-worker-id": "worker-a" };

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/renew`, headers });

    expect(response.statusCode).toBe(statusCode);
  });
});

describe("an x-worker-id that says nothing", () => {
  it.each([
    { call: "renew", given: "without x-worker-id", headers: authHeaders(), payload: undefined },
    { call: "renew", given: "with an empty x-worker-id", headers: workerHeaders(""), payload: undefined },
    { call: "renew", given: "with a whitespace-only x-worker-id", headers: workerHeaders("  "), payload: undefined },
    { call: "claim", given: "with an empty x-worker-id", headers: workerHeaders(""), payload: { tags: [], limit: 1 } },
    { call: "ack", given: "with an empty x-worker-id", headers: workerHeaders(""), payload: undefined },
    { call: "fail", given: "with an empty x-worker-id", headers: workerHeaders(""), payload: { error: "boom", permanent: false } },
  ])("answers 400 to $call $given and leaves the event as it was", async ({ call, headers, payload }) => {
    const id = await enqueueClaimedSixMinutesAgo("worker-a");
    const before = await deps().events.get(id);
    const url = call === "claim" ? "/events/claim" : `/events/${id}/${call}`;

    const response = await injectJson(server(), { method: "POST", url, headers, payload });

    expect({ statusCode: response.statusCode, event: await deps().events.get(id) }).toEqual({ statusCode: 400, event: before });
  });
});

describe("a former holder settling its event", () => {
  it.each([
    { call: "ack", settled: "ack", payload: undefined },
    { call: "fail", settled: "fail", payload: { error: "boom", permanent: false } },
    { call: "fail", settled: "dead-letter", payload: { error: "boom", permanent: true } },
  ])("answers 204 to worker-a's $settled once worker-b has taken its claim, and leaves the event as it was", async ({ call, payload }) => {
    const id = await enqueueClaimedSixMinutesAgo("worker-a");
    await injectJson(server(), { method: "POST", url: "/events/claim", headers: workerHeaders("worker-b"), payload: { tags: [], limit: 1 } });
    const before = await deps().events.get(id);

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/${call}`, headers: workerHeaders("worker-a"), payload });

    expect({ statusCode: response.statusCode, event: await deps().events.get(id) }).toEqual({ statusCode: 204, event: before });
  });
});

describe("a former holder that names no worker", () => {
  it.each([
    { call: "ack", does: "acks", payload: undefined, changed: { ackedAt: expect.anything() } },
    { call: "fail", does: "fails back", payload: { error: "boom", permanent: false }, changed: { claimedAt: null, attempts: 1 } },
    { call: "fail", does: "dead-letters", payload: { error: "boom", permanent: true }, changed: { deadAt: expect.anything() } },
  ])("$does the event worker-b has taken from it", async ({ call, payload, changed }) => {
    const id = await enqueueClaimedSixMinutesAgo("worker-a");
    await injectJson(server(), { method: "POST", url: "/events/claim", headers: workerHeaders("worker-b"), payload: { tags: [], limit: 1 } });

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/${call}`, headers: authHeaders(), payload });

    expect({ statusCode: response.statusCode, event: await deps().events.get(id) }).toMatchObject({ statusCode: 204, event: changed });
  });
});

describe("a cluster token settling its event", () => {
  it("acks the event cluster east claimed although it sends x-worker-id worker-a", async () => {
    const headers = await clusterHeaders();
    const { id } = await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });
    await injectJson(server(), { method: "POST", url: "/events/claim", headers, payload: { tags: [], limit: 1 } });

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/ack`, headers: { ...headers, "x-worker-id": "worker-a" } });

    expect({ statusCode: response.statusCode, event: await deps().events.get(id) }).toMatchObject({
      statusCode: 204,
      event: { claimedBy: "cluster:east", ackedAt: expect.anything() },
    });
  });
});
