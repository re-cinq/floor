import { beforeEach, describe, expect, it } from "vitest";
import { HTTP_NO_CONTENT } from "../http-status.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const HTTP_FORBIDDEN = 403;
const HTTP_UNAUTHORIZED = 401;
const CLAIM_LIMIT = 1;
const INITIAL_TIME = new Date("2026-01-01T00:00:00Z");
const AFTER_STALE = new Date("2026-01-01T00:06:00Z");
const FORMER_ADDRESS = "10.0.0.1";
const TAKEOVER_ADDRESS = "10.0.0.2";
const UNKNOWN_EVENT_ID = "900000000000099";

let clock = INITIAL_TIME;
const { server, deps } = setupTestServer({}, () => clock);

beforeEach(() => {
  clock = INITIAL_TIME;
});

async function clusterHeaders(clusterId: string): Promise<Record<string, string>> {
  const created = await injectJson<{ token: string }>(server(), {
    method: "POST",
    url: "/clusters",
    headers: authHeaders(),
    payload: { id: clusterId, tags: ["kind:agent"] },
  });

  return { authorization: `Bearer ${created.result.token}` };
}

async function settleStatuses(
  eventId: string,
  headers: Record<string, string>,
  remoteAddress?: string,
): Promise<number[]> {
  const calls = [
    { url: `/events/${eventId}/ack`, payload: undefined },
    { url: `/events/${eventId}/fail`, payload: { error: "late", permanent: false } },
    { url: `/events/${eventId}/fail`, payload: { error: "late", permanent: true } },
  ];
  const statuses: number[] = [];

  for (const call of calls) {
    const response = await injectJson(server(), {
      method: "POST",
      url: call.url,
      headers,
      payload: call.payload,
      remoteAddress,
    });

    statuses.push(response.statusCode);
  }

  return statuses;
}

async function enqueueTagged(tags: string[]): Promise<string> {
  const event = await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" }, tags });

  return event.id;
}

async function claimAs(headers: Record<string, string>, tags: string[], remoteAddress?: string): Promise<void> {
  await injectJson(server(), { method: "POST", url: "/events/claim", headers, payload: { tags, limit: CLAIM_LIMIT }, remoteAddress });
}

async function settleAndCompare(id: string, headers: Record<string, string>, remoteAddress?: string) {
  const before = await deps().events.get(id);
  const statuses = await settleStatuses(id, headers, remoteAddress);
  const after = await deps().events.get(id);

  return { statuses, claimedBy: before?.claimedBy, after, before };
}

describe("late ack and fail calls", () => {
  it("leaves a dispatch taken over by worker-b unchanged when the former address acks or fails without x-worker-id", async () => {
    const { id } = await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });

    await injectJson(server(), {
      method: "POST",
      url: "/events/claim",
      headers: authHeaders(),
      payload: { tags: [], limit: CLAIM_LIMIT },
      remoteAddress: FORMER_ADDRESS,
    });

    clock = AFTER_STALE;

    await injectJson(server(), {
      method: "POST",
      url: "/events/claim",
      headers: { ...authHeaders(), "x-worker-id": "worker-b" },
      payload: { tags: [], limit: CLAIM_LIMIT },
      remoteAddress: TAKEOVER_ADDRESS,
    });

    const before = await deps().events.get(id);
    const statuses = await settleStatuses(id, authHeaders(), FORMER_ADDRESS);

    expect({ statuses, event: await deps().events.get(id) }).toEqual({
      statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT],
      event: before,
    });
  });

  it("answers 204 when a cluster token acks or fails an event id the floor does not have", async () => {
    const eastHeaders = await clusterHeaders("east");
    const statuses = await settleStatuses(UNKNOWN_EVENT_ID, eastHeaders);

    expect(statuses).toEqual([HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT]);
  });

  it("answers 403 and leaves the event unchanged when a cluster token acks or fails an event last claimed by another cluster", async () => {
    const [eastHeaders, westHeaders] = await Promise.all([clusterHeaders("east"), clusterHeaders("west")]);
    const { id } = await deps().events.enqueue({
      name: "station_run.dispatch",
      payload: { visitId: "v1" },
      tags: ["kind:agent"],
    });

    await injectJson(server(), {
      method: "POST",
      url: "/events/claim",
      headers: westHeaders,
      payload: { tags: ["kind:agent"], limit: CLAIM_LIMIT },
    });

    const before = await deps().events.get(id);
    const statuses = await settleStatuses(id, eastHeaders);

    expect({ statuses, event: await deps().events.get(id) }).toEqual({
      statuses: [HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN],
      event: before,
    });
  });

  it("leaves a dispatch cluster east took over unchanged when the former address acks or fails without x-worker-id", async () => {
    const eastHeaders = await clusterHeaders("east");
    const id = await enqueueTagged(["kind:agent"]);

    await claimAs(authHeaders(), ["kind:agent"], FORMER_ADDRESS);
    clock = AFTER_STALE;
    await claimAs(eastHeaders, ["kind:agent"], TAKEOVER_ADDRESS);

    const settled = await settleAndCompare(id, authHeaders(), FORMER_ADDRESS);

    expect(settled).toEqual({
      statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT],
      claimedBy: "cluster:east",
      after: settled.before,
      before: settled.before,
    });
  });

  it.each<{ caller: string; headers: Record<string, string> }>([
    { caller: "no token", headers: {} },
    { caller: "a made-up token", headers: { authorization: "Bearer made-up-token" } },
  ])("answers 401 to an ack or fail with $caller and leaves the event unchanged", async ({ headers }) => {
    const id = await enqueueTagged([]);

    await claimAs({ ...authHeaders(), "x-worker-id": "worker-a" }, []);

    const settled = await settleAndCompare(id, headers);

    expect(settled).toEqual({
      statuses: [HTTP_UNAUTHORIZED, HTTP_UNAUTHORIZED, HTTP_UNAUTHORIZED],
      claimedBy: "worker-a",
      after: settled.before,
      before: settled.before,
    });
  });
});
