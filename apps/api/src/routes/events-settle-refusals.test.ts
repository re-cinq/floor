import { describe, expect, it, vi } from "vitest";
import { setupMemoryServer } from "../memory-server-fixtures.js";
import { authHeaders, injectJson } from "../test-server.js";

const HTTP_NO_CONTENT = 204;
const HTTP_INTERNAL_ERROR = 500;
const CLAIM_LIMIT = 1;
const STRANGER_ADDRESS = "10.0.0.9";
const AGENT_TAG = "kind:agent";

const { server, deps } = setupMemoryServer();

const SETTLES = [
  { url: "ack", payload: undefined },
  { url: "fail", payload: { error: "late", permanent: false } },
  { url: "fail", payload: { error: "late", permanent: true } },
];

async function clusterHeaders(id: string): Promise<Record<string, string>> {
  const { result } = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id, tags: [AGENT_TAG] } });

  return { authorization: `Bearer ${result.token}` };
}

async function claimedAs(headers: Record<string, string>, tags: string[]): Promise<string> {
  const { id } = await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" }, tags });

  await injectJson(server(), { method: "POST", url: "/events/claim", headers, payload: { tags, limit: CLAIM_LIMIT } });

  return id;
}

async function settleAll(id: string, headers: Record<string, string>, remoteAddress?: string) {
  const before = await deps().events.get(id);
  const statuses: number[] = [];

  for (const settle of SETTLES) {
    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/${settle.url}`, headers, payload: settle.payload, remoteAddress });

    statuses.push(response.statusCode);
  }

  return { statuses, before, after: await deps().events.get(id) };
}

describe("an unnamed service-token ack or fail on a claim it does not hold", () => {
  it("leaves a dispatch worker-a holds unchanged when another address acks or fails without x-worker-id", async () => {
    const id = await claimedAs({ ...authHeaders(), "x-worker-id": "worker-a" }, []);

    const settled = await settleAll(id, authHeaders(), STRANGER_ADDRESS);

    expect(settled).toEqual({ statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT], before: expect.objectContaining({ claimedBy: "worker-a" }), after: settled.before });
  });

  it("leaves a dispatch cluster east holds unchanged when a service token naming cluster west acks or fails it", async () => {
    const id = await claimedAs(await clusterHeaders("east"), [AGENT_TAG]);

    const settled = await settleAll(id, { ...authHeaders(), "x-floor-cluster": "west" });

    expect(settled).toEqual({ statuses: [HTTP_NO_CONTENT, HTTP_NO_CONTENT, HTTP_NO_CONTENT], before: expect.objectContaining({ claimedBy: "cluster:east" }), after: settled.before });
  });

  it("refuses and leaves a dispatch cluster east holds unchanged when the cluster registry errors", async () => {
    const id = await claimedAs(await clusterHeaders("east"), [AGENT_TAG]);

    vi.spyOn(deps().clusters, "list").mockRejectedValue(new Error("registry unreachable"));
    const settled = await settleAll(id, authHeaders(), STRANGER_ADDRESS);

    expect(settled).toEqual({
      statuses: [HTTP_INTERNAL_ERROR, HTTP_INTERNAL_ERROR, HTTP_INTERNAL_ERROR],
      before: expect.objectContaining({ claimedBy: "cluster:east" }),
      after: settled.before,
    });
  });
});
