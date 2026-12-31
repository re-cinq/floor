import { describe, expect, it } from "vitest";
import { TAGS, clusterTestServer, type Headers } from "./cluster-caller-fixtures.js";
import { authHeaders, injectJson } from "../test-server.js";

const { server, deps, clusterHeaders, openAgentVisit } = clusterTestServer();

const UNKNOWN_VISIT = "0b0e7d3c-6f1a-4a52-9d3e-2f6f1c1e9a01";
const CLAIM_LIMIT = 10;

interface ClaimedEvent {
  id: string;
  name: string;
  payload: { visitId?: string };
}

interface Opened {
  runId: string;
  visitId: string;
}

interface Held {
  visitId: string;
  dispatchId: string;
}

async function claimDispatch(headers: Headers): Promise<Held> {
  const { result } = await injectJson<ClaimedEvent[]>(server(), { method: "POST", url: "/events/claim", headers, payload: { tags: TAGS, limit: CLAIM_LIMIT } });
  const dispatch = result.find((event) => event.name === "station_run.dispatch")!;

  return { visitId: dispatch.payload.visitId!, dispatchId: dispatch.id };
}

async function settle(path: string, headers: Headers, payload?: object): Promise<number> {
  const response = await server().inject({ method: "POST", url: path, headers, payload });

  return response.statusCode;
}

async function askBrief(visitId: string, headers: Headers) {
  const response = await injectJson<Record<string, unknown>>(server(), { method: "GET", url: `/station-runs/${visitId}/brief`, headers });

  return { status: response.statusCode, body: response.result };
}

const refusedCases: { holding: string; arrange: (asking: { east: Headers; visitId: string }) => Promise<string> }[] = [
  { holding: "nobody claimed the dispatch", arrange: async ({ visitId }) => visitId },
  {
    holding: "cluster west holds the dispatch",
    arrange: async () => (await claimDispatch(await clusterHeaders("west"))).visitId,
  },
  {
    holding: 'the service worker "legacy" holds the dispatch',
    arrange: async () => (await claimDispatch({ ...authHeaders(), "x-worker-id": "legacy" })).visitId,
  },
  {
    holding: "east itself already acked the dispatch",
    arrange: async ({ east }) => {
      const { visitId, dispatchId } = await claimDispatch(east);
      await settle(`/events/${dispatchId}/ack`, east);

      return visitId;
    },
  },
  {
    holding: "east itself failed the dispatch back",
    arrange: async ({ east }) => {
      const { visitId, dispatchId } = await claimDispatch(east);
      await settle(`/events/${dispatchId}/fail`, east, { error: "the pod did not start", permanent: false });

      return visitId;
    },
  },
  {
    holding: "the visit does not exist",
    arrange: async ({ east }) => {
      await claimDispatch(east);

      return UNKNOWN_VISIT;
    },
  },
];

describe("GET /station-runs/:id/brief, asked with cluster east's token", () => {
  it.each(refusedCases)("returns 403 for the claim, not the scope, when $holding", async ({ arrange }) => {
    const east = await clusterHeaders("east");
    const { visitId } = await openAgentVisit();
    const askedVisit = await arrange({ east, visitId });

    expect(await askBrief(askedVisit, east)).toEqual({
      status: 403,
      body: { type: "about:blank", title: "Forbidden", status: 403, detail: expect.not.stringContaining("Insufficient scope") },
    });
  });

  it("returns 200 with the service token's brief for the dispatch east holds", async () => {
    const east = await clusterHeaders("east");
    await openAgentVisit();
    const { visitId } = await claimDispatch(east);
    const service = await askBrief(visitId, authHeaders());

    expect(await askBrief(visitId, east)).toEqual({ status: 200, body: { ...service.body, token: expect.any(String) } });
  });

  it.each([
    {
      ending: "its run was cancelled",
      end: ({ runId }: Opened) => deps().runs.cancel(runId, "no longer needed"),
      detail: ({ runId, visitId }: Opened) => `run "${runId}" has ended, so station run "${visitId}" is not dispatched`,
    },
    {
      ending: "the visit was reported",
      end: ({ visitId }: Opened) => deps().runs.report(visitId, { outcome: "success" }),
      detail: ({ visitId }: Opened) => `station run "${visitId}" is already done`,
    },
  ])("returns 409 to the holder once $ending", async ({ end, detail }) => {
    const east = await clusterHeaders("east");
    const opened = await openAgentVisit();
    await claimDispatch(east);
    await end(opened);

    expect(await askBrief(opened.visitId, east)).toEqual({
      status: 409,
      body: { type: "about:blank", title: "Conflict", status: 409, detail: detail(opened) },
    });
  });

  it("returns 200 between claim and ack on the one cluster token it registered with", async () => {
    const east = await clusterHeaders("east");
    const registered = await server().inject({ method: "PUT", url: "/clusters/east", headers: east, payload: { tags: TAGS } });
    const opened = await openAgentVisit();
    const held = await claimDispatch(east);
    const brief = await askBrief(held.visitId, east);
    const acked = await settle(`/events/${held.dispatchId}/ack`, east);

    expect({ registered: registered.statusCode, claimed: held.visitId, brief: brief.status, acked }).toEqual({
      registered: 204,
      claimed: opened.visitId,
      brief: 200,
      acked: 204,
    });
  });
});

describe("POST /station-runs/:id/sink", () => {
  it("returns 403 for scope to the token of the cluster that holds the dispatch", async () => {
    const east = await clusterHeaders("east");
    await openAgentVisit();
    const { visitId } = await claimDispatch(east);
    const response = await injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/sink`, headers: east, payload: {} });

    expect({ status: response.statusCode, body: response.result }).toMatchObject({ status: 403, body: { detail: "Insufficient scope" } });
  });
});
