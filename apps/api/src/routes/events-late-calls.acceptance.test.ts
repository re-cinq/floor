import { beforeEach, describe, expect, it } from "vitest";
import { HTTP_NO_CONTENT } from "../http-status.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { SETTLE_CASES } from "./events-settle-fixtures.js";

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
  const statuses: number[] = [];

  for (const call of SETTLE_CASES) {
    const response = await injectJson(server(), {
      method: "POST",
      url: `/events/${eventId}/${call.url}`,
      headers,
      payload: call.payload,
      remoteAddress,
    });

    statuses.push(response.statusCode);
  }

  return statuses;
}

type SettledKind = "acked" | "dead" | "dropped";
type ForeignStanding = "waiting unclaimed" | "last claimed by worker-a" | "last claimed by cluster west" | "claimed by cluster east and then taken over by cluster west";

interface SettledScenario {
  state: string;
  kind: SettledKind;
  byCluster: boolean;
}

const ALREADY_SETTLED: SettledScenario[] = [
  { state: "acked by worker-a", kind: "acked", byCluster: false },
  { state: "dead-lettered by worker-a", kind: "dead", byCluster: false },
  { state: "acked by cluster east", kind: "acked", byCluster: true },
  { state: "dead-lettered by cluster east", kind: "dead", byCluster: true },
  { state: "dropped", kind: "dropped", byCluster: false },
];
const FOREIGN_STANDINGS: { standing: ForeignStanding; expectedClaimedBy: string | null }[] = [
  { standing: "waiting unclaimed", expectedClaimedBy: null },
  { standing: "last claimed by worker-a", expectedClaimedBy: "worker-a" },
  { standing: "last claimed by cluster west", expectedClaimedBy: "cluster:west" },
  { standing: "claimed by cluster east and then taken over by cluster west", expectedClaimedBy: "cluster:west" },
];
const UNAUTHENTICATED: { caller: string; headers: Record<string, string> }[] = [
  { caller: "no token", headers: {} },
  { caller: "a made-up token", headers: { authorization: "Bearer made-up-token" } },
];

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

async function enqueueAlreadySettled({ kind, byCluster }: SettledScenario): Promise<{ id: string; headers: Record<string, string> }> {
  if (kind === "dropped") {
    const event = await deps().events.enqueue({ name: "node.settled-check.start", payload: {} });
    await deps().events.dropByName(event.name);

    return { id: event.id, headers: authHeaders() };
  }

  const headers = byCluster ? await clusterHeaders("east") : { ...authHeaders(), "x-worker-id": "worker-a" };
  const tags = byCluster ? ["kind:agent"] : [];
  const id = await enqueueTagged(tags);
  await claimAs(headers, tags);
  const url = kind === "acked" ? `/events/${id}/ack` : `/events/${id}/fail`;
  const payload = kind === "acked" ? undefined : { error: "done", permanent: true };
  await injectJson(server(), { method: "POST", url, headers, payload });

  return { id, headers };
}

async function enqueueForeignToEast(standing: ForeignStanding, eastHeaders: Record<string, string>, westHeaders: Record<string, string>): Promise<string> {
  const id = await enqueueTagged(["kind:agent"]);

  if (standing === "waiting unclaimed") return id;

  if (standing === "last claimed by worker-a") {
    await claimAs({ ...authHeaders(), "x-worker-id": "worker-a" }, ["kind:agent"]);

    return id;
  }

  if (standing === "claimed by cluster east and then taken over by cluster west") {
    await claimAs(eastHeaders, ["kind:agent"]);
    clock = AFTER_STALE;
  }

  await claimAs(westHeaders, ["kind:agent"]);

  return id;
}

describe("late ack and fail calls", () => {
  it.each(SETTLE_CASES)("answers 204 and settles a claimed dispatch when its holder $action it", async ({ url, payload, expected }) => {
    const workerHeaders = { ...authHeaders(), "x-worker-id": "worker-a" };
    const eastHeaders = await clusterHeaders("east");
    const workerId = await enqueueTagged([]);
    await claimAs(workerHeaders, []);
    const clusterId = await enqueueTagged(["kind:agent"]);
    await claimAs(eastHeaders, ["kind:agent"]);

    const [workerRes, clusterRes] = await Promise.all([
      injectJson(server(), { method: "POST", url: `/events/${workerId}/${url}`, headers: workerHeaders, payload }),
      injectJson(server(), { method: "POST", url: `/events/${clusterId}/${url}`, headers: eastHeaders, payload }),
    ]);

    expect({
      statuses: [workerRes.statusCode, clusterRes.statusCode],
      workerEvent: await deps().events.get(workerId),
      clusterEvent: await deps().events.get(clusterId),
    }).toMatchObject({
      statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT],
      workerEvent: { claimedBy: "worker-a", ...expected },
      clusterEvent: { claimedBy: "cluster:east", ...expected },
    });
  });

  it("answers 204 when a cluster token or service token acks or fails an event id the floor does not have", async () => {
    const eastHeaders = await clusterHeaders("east");
    const [clusterStatuses, serviceStatuses] = await Promise.all([
      settleStatuses(UNKNOWN_EVENT_ID, eastHeaders),
      settleStatuses(UNKNOWN_EVENT_ID, authHeaders()),
    ]);

    expect({ clusterStatuses, serviceStatuses }).toEqual({
      clusterStatuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT],
      serviceStatuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT],
    });
  });

  it.each(ALREADY_SETTLED)("answers 204 and leaves a settled event unchanged when ack or fail is called on an event that is already $state", async (scenario) => {
    const { id, headers } = await enqueueAlreadySettled(scenario);
    const settled = await settleAndCompare(id, headers);

    expect(settled).toEqual({
      statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT],
      claimedBy: settled.before?.claimedBy,
      after: settled.before,
      before: settled.before,
    });
  });

  it.each(FOREIGN_STANDINGS)("answers 403 and leaves the event unchanged when cluster east's token acks or fails an event $standing", async ({ standing, expectedClaimedBy }) => {
    const [eastHeaders, westHeaders] = await Promise.all([clusterHeaders("east"), clusterHeaders("west")]);
    const id = await enqueueForeignToEast(standing, eastHeaders, westHeaders);
    const settled = await settleAndCompare(id, eastHeaders);

    expect(settled).toEqual({
      statuses: [HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN],
      claimedBy: expectedClaimedBy,
      after: settled.before,
      before: settled.before,
    });
  });

  it("leaves a dispatch taken over by worker-b unchanged when the former address acks or fails without x-worker-id", async () => {
    const id = await enqueueTagged([]);
    await claimAs(authHeaders(), [], FORMER_ADDRESS);
    clock = AFTER_STALE;
    await claimAs({ ...authHeaders(), "x-worker-id": "worker-b" }, [], TAKEOVER_ADDRESS);

    const settled = await settleAndCompare(id, authHeaders(), FORMER_ADDRESS);

    expect(settled).toEqual({
      statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT],
      claimedBy: "worker-b",
      after: settled.before,
      before: settled.before,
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

  it.each(UNAUTHENTICATED)("answers 401 to an ack or fail with $caller and leaves the event unchanged", async ({ headers }) => {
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
