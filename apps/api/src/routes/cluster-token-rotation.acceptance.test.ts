import { describe, expect, it } from "vitest";
import { SERVICE_TOKEN, authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const CLAIM_LIMIT = 10;
const AGENT_TAGS = ["kind:agent"];

interface ClaimedEvent {
  id: string;
}

async function createCluster(clusterId: string, tags: string[]): Promise<string> {
  const { result } = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: clusterId, tags } });

  return result.token;
}

async function rotate(clusterId: string, payload?: object): Promise<string> {
  const response = await injectJson<{ token: string }>(server(), { method: "POST", url: `/clusters/${clusterId}/token`, headers: authHeaders(), payload });

  if (response.statusCode !== HTTP_OK) throw new Error(`POST /clusters/${clusterId}/token returned ${response.statusCode}`);

  return response.result.token;
}

async function registerStatus(clusterId: string, token: string, tags: string[] = AGENT_TAGS): Promise<number> {
  const response = await server().inject({ method: "PUT", url: `/clusters/${clusterId}`, headers: bearerHeaders(token), payload: { tags } });

  return response.statusCode;
}

async function clusterLoopStatuses(clusterId: string, token: string): Promise<number[]> {
  const headers = bearerHeaders(token);

  await deps().events.enqueue({ name: "agent_definition.changed", payload: { id: "reviewer" }, tags: [...AGENT_TAGS, `cluster:${clusterId}`] });
  const registered = await registerStatus(clusterId, token, [...AGENT_TAGS, `cluster:${clusterId}`]);
  const claim = await injectJson<ClaimedEvent[] | null>(server(), {
    method: "POST",
    url: "/events/claim",
    headers,
    payload: { tags: [...AGENT_TAGS, `cluster:${clusterId}`], limit: CLAIM_LIMIT },
  });
  const claimed = claim.result ?? [];
  const acked = await server().inject({ method: "POST", url: `/events/${claimed.length > 0 ? claimed[0].id : "missing"}/ack`, headers });

  return [registered, claim.statusCode, acked.statusCode];
}

function bearerHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

describe("rotating a cluster's token", () => {
  it("keeps the old token registering east beside the new one until the new one is used once, then answers 401 to the old", async () => {
    const oldToken = await createCluster("east", AGENT_TAGS);
    const newToken = await rotate("east");
    const statuses = [await registerStatus("east", oldToken), await registerStatus("east", newToken), await registerStatus("east", oldToken)];

    expect(statuses).toEqual([HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_UNAUTHORIZED]);
  });

  it("answers 401 to the old token at once after a rotation with revokePrevious", async () => {
    const oldToken = await createCluster("east", AGENT_TAGS);

    await rotate("east", { revokePrevious: true });

    expect(await registerStatus("east", oldToken)).toBe(HTTP_UNAUTHORIZED);
  });

  it("keeps exactly the token in use and the newest working after two rotations before the new one was used", async () => {
    const oldToken = await createCluster("east", AGENT_TAGS);
    const middleToken = await rotate("east");
    const newestToken = await rotate("east");
    const statuses = [await registerStatus("east", oldToken), await registerStatus("east", middleToken), await registerStatus("east", newestToken)];

    expect(statuses).toEqual([HTTP_NO_CONTENT, HTTP_UNAUTHORIZED, HTTP_NO_CONTENT]);
  });

  it("gives east, registered with the service token, a first token limited to its tags, while the service token still registers it", async () => {
    await registerStatus("east", SERVICE_TOKEN);
    const token = await rotate("east");
    const statuses = {
      ownTags: await registerStatus("east", token),
      moreTags: await registerStatus("east", token, [...AGENT_TAGS, "gpu"]),
      service: await registerStatus("east", SERVICE_TOKEN),
    };
    const { result: clusters } = await injectJson<{ id: string; ownToken: boolean }[]>(server(), { method: "GET", url: "/clusters", headers: authHeaders() });
    const east = clusters.find((cluster) => cluster.id === "east");

    expect({ statuses, east: east?.ownToken }).toEqual({
      statuses: { ownTags: HTTP_NO_CONTENT, moreTags: HTTP_FORBIDDEN, service: HTTP_NO_CONTENT },
      east: true,
    });
  });

  it("stops both tokens of east once east is removed", async () => {
    const oldToken = await createCluster("east", AGENT_TAGS);
    const newToken = await rotate("east");

    await server().inject({ method: "DELETE", url: "/clusters/east", headers: authHeaders() });

    expect([await registerStatus("east", oldToken), await registerStatus("east", newToken)]).toEqual([HTTP_UNAUTHORIZED, HTTP_UNAUTHORIZED]);
  });

  it("runs east's register, claim and ack across a rotation without a refused request", async () => {
    const oldToken = await createCluster("east", AGENT_TAGS);
    const before = await clusterLoopStatuses("east", oldToken);
    const newToken = await rotate("east");
    const during = await clusterLoopStatuses("east", oldToken);
    const after = await clusterLoopStatuses("east", newToken);

    expect({ before, during, after }).toEqual({
      before: [HTTP_NO_CONTENT, HTTP_OK, HTTP_NO_CONTENT],
      during: [HTTP_NO_CONTENT, HTTP_OK, HTTP_NO_CONTENT],
      after: [HTTP_NO_CONTENT, HTTP_OK, HTTP_NO_CONTENT],
    });
  });
});

