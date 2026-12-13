import { describe, expect, it, vi } from "vitest";
import { authHeaders, injectJson, setupTestServer, VISIT_TOKEN_SECRET } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const { server, pool, deps } = setupTestServer();

const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_INTERNAL_ERROR = 500;
const CLAIM_LIMIT = 10;
const EARLIER_SEEN = new Date("2025-12-31T23:59:00Z");
const EXPECTED_SEEN = "2026-01-01T00:00:00.000Z";
const FUTURE_DEADLINE = new Date("2026-01-01T01:00:00Z");
const STALE_SEEN = new Date("2025-12-31T23:50:00Z");
const VISIT_ID = "00000000-0000-4000-8000-000000000001";

interface ClusterEntry {
  id: string;
  paused?: boolean;
  lastSeenAt?: Date | string;
}

interface ClaimedEvent {
  id: string;
  name: string;
}

describe("cluster pause and resume", () => {
  it("returns nothing for a paused cluster claim while keeping the dispatch claimable by another cluster", async () => {
    await registerCluster("east");
    await registerCluster("west");
    const dispatchId = await enqueueAgentDispatch("v1");

    const pauseResponse = await pauseCluster("east");
    const eastClaim = await claimForCluster("east");
    const westClaim = await claimForCluster("west");
    const [clustersEntries, versionClusters] = await Promise.all([getClusters(), getVersionClusters()]);

    expect({
      pauseAccepted: isOkStatus(pauseResponse.statusCode),
      eastClaimStatus: eastClaim.statusCode,
      westClaimStatus: westClaim.statusCode,
      westClaimedIds: claimedIdsOf(westClaim.result),
      clustersPaused: pausedMapOf(clustersEntries),
      versionPaused: pausedMapOf(versionClusters),
    }).toEqual({
      pauseAccepted: true,
      eastClaimStatus: HTTP_NO_CONTENT,
      westClaimStatus: HTTP_OK,
      westClaimedIds: [dispatchId],
      clustersPaused: { east: true, west: false },
      versionPaused: { east: true, west: false },
    });
  });

  it("makes the next claim return the pending dispatch once the cluster is resumed", async () => {
    await registerCluster("east");
    await pauseCluster("east");
    const dispatchId = await enqueueAgentDispatch("v2");

    const whilePaused = await claimForCluster("east");
    const resumeResponse = await resumeCluster("east");
    const afterResume = await claimForCluster("east");
    const [clustersEntries, versionClusters] = await Promise.all([getClusters(), getVersionClusters()]);

    expect({
      resumeAccepted: isOkStatus(resumeResponse.statusCode),
      whilePausedStatus: whilePaused.statusCode,
      afterResumeStatus: afterResume.statusCode,
      afterResumeIds: claimedIdsOf(afterResume.result),
      clustersPaused: pausedMapOf(clustersEntries),
      versionPaused: pausedMapOf(versionClusters),
    }).toEqual({
      resumeAccepted: true,
      whilePausedStatus: HTTP_NO_CONTENT,
      afterResumeStatus: HTTP_OK,
      afterResumeIds: [dispatchId],
      clustersPaused: { east: false },
      versionPaused: { east: false },
    });
  });

  it("still updates lastSeenAt when a paused cluster registers", async () => {
    await registerCluster("east");
    await pauseCluster("east");
    await pool().query("update clusters set last_seen_at = $1 where id = $2", [EARLIER_SEEN, "east"]);

    const registerResponse = await registerCluster("east");
    const [clustersEntries, versionClusters] = await Promise.all([getClusters(), getVersionClusters()]);
    const clustersEntry = clustersEntries.find((cluster) => cluster.id === "east");
    const versionEntry = versionClusters.find((cluster) => cluster.id === "east");

    expect({
      registerStatus: registerResponse.statusCode,
      clustersEntry: summaryOf(clustersEntry),
      versionEntry: summaryOf(versionEntry),
    }).toEqual({
      registerStatus: HTTP_NO_CONTENT,
      clustersEntry: { id: "east", paused: true, lastSeenAt: EXPECTED_SEEN },
      versionEntry: { id: "east", paused: true, lastSeenAt: EXPECTED_SEEN },
    });
  });

  it("returns 404 for an unknown cluster id and leaves registered clusters unchanged", async () => {
    const response = await pauseCluster("missing");
    const versionClusters = await getVersionClusters();

    expect({ statusCode: response.statusCode, clusters: versionClusters }).toEqual({
      statusCode: HTTP_NOT_FOUND,
      clusters: [],
    });
  });

  it("returns 404 when resuming an unknown cluster id and registers no cluster", async () => {
    const response = await resumeCluster("missing");
    const versionClusters = await getVersionClusters();

    expect({ statusCode: response.statusCode, clusters: versionClusters }).toEqual({
      statusCode: HTTP_NOT_FOUND,
      clusters: [],
    });
  });

  it("answers 500 and hands out no event when the paused check fails, leaving the dispatch claimable", async () => {
    await registerCluster("east");
    await registerCluster("west");
    const dispatchId = await enqueueAgentDispatch("v5");
    const isPaused = vi.spyOn(deps().clusters, "isPaused").mockRejectedValueOnce(new Error("connection terminated"));

    const eastClaim = await claimForCluster("east").finally(() => isPaused.mockRestore());
    const westClaim = await claimForCluster("west");

    expect({
      eastClaimStatus: eastClaim.statusCode,
      eastClaimedIds: claimedIdsOf(eastClaim.result),
      westClaimedIds: claimedIdsOf(westClaim.result),
    }).toEqual({
      eastClaimStatus: HTTP_INTERNAL_ERROR,
      eastClaimedIds: [],
      westClaimedIds: [dispatchId],
    });
  });

  it("refuses a visit token on PUT /clusters/{id}/paused with 403 and leaves the cluster unpaused", async () => {
    await registerCluster("east");
    const visitToken = mintVisitToken(VISIT_ID, FUTURE_DEADLINE, VISIT_TOKEN_SECRET);

    const response = await pauseCluster("east", { authorization: `Bearer ${visitToken}` });
    const versionClusters = await getVersionClusters();

    expect({
      statusCode: response.statusCode,
      clusters: versionClusters.map(({ id, paused }) => ({ id, paused })),
      pausedChanges: versionClusters.filter((cluster) => cluster.paused === true),
    }).toEqual({
      statusCode: HTTP_FORBIDDEN,
      clusters: [{ id: "east", paused: false }],
      pausedChanges: [],
    });
  });

  it("refuses a cluster token on GET /clusters and PUT /clusters/{id}/paused with 403 and leaves the cluster unpaused", async () => {
    const headers = await createClusterHeaders("east");

    const [getResponse, putResponse] = await Promise.all([
      server().inject({ method: "GET", url: "/clusters", headers }),
      pauseCluster("east", headers),
    ]);
    const clustersEntries = await getClusters();

    expect({
      getStatus: getResponse.statusCode,
      listed: clusterEntriesOf(getResponse.result).map(({ id }) => id),
      putStatus: putResponse.statusCode,
      paused: pausedMapOf(clustersEntries),
    }).toEqual({
      getStatus: HTTP_FORBIDDEN,
      listed: [],
      putStatus: HTTP_FORBIDDEN,
      paused: { east: false },
    });
  });

  it.each<{ label: string; headers: Record<string, string> }>([
    { label: "no bearer", headers: {} },
    { label: 'the bearer "made-up"', headers: { authorization: "Bearer made-up" } },
  ])("answers 401 on PUT /clusters/{id}/paused for $label and leaves the cluster unpaused", async ({ headers }) => {
    await registerCluster("east");

    const response = await pauseCluster("east", headers);
    const versionClusters = await getVersionClusters();

    expect({ statusCode: response.statusCode, paused: pausedMapOf(versionClusters) }).toEqual({ statusCode: HTTP_UNAUTHORIZED, paused: { east: false } });
  });

  it.each([
    { label: "no body", payload: undefined },
    { label: "an empty body", payload: {} },
    { label: 'paused "yes"', payload: { paused: "yes" } },
    { label: "paused 1", payload: { paused: 1 } },
  ])("answers 400 on PUT /clusters/{id}/paused for $label and leaves the cluster unpaused", async ({ payload }) => {
    await registerCluster("east");

    const response = await server().inject({ method: "PUT", url: "/clusters/east/paused", headers: authHeaders(), payload });
    const versionClusters = await getVersionClusters();

    expect({ statusCode: response.statusCode, paused: pausedMapOf(versionClusters) }).toEqual({ statusCode: HTTP_BAD_REQUEST, paused: { east: false } });
  });

  it.each([
    { label: "no bearer", headers: {}, statusCode: HTTP_UNAUTHORIZED },
    { label: 'the bearer "made-up"', headers: { authorization: "Bearer made-up" }, statusCode: HTTP_UNAUTHORIZED },
    { label: "a visit token", headers: { authorization: `Bearer ${mintVisitToken(VISIT_ID, FUTURE_DEADLINE, VISIT_TOKEN_SECRET)}` }, statusCode: HTTP_FORBIDDEN },
  ])("refuses GET /clusters for $label, listing no cluster", async ({ headers, statusCode }) => {
    await registerCluster("east");

    const response = await server().inject({ method: "GET", url: "/clusters", headers });

    expect({ statusCode: response.statusCode, listed: clusterEntriesOf(response.result).map(({ id }) => id) }).toEqual({ statusCode, listed: [] });
  });

  it("returns nothing for a claim naming a paused cluster in a repeated x-floor-cluster header", async () => {
    await registerCluster("east");
    await pauseCluster("east");
    const dispatchId = await enqueueAgentDispatch("v4");

    const response = await injectJson<ClaimedEvent[] | null>(server(), {
      method: "POST",
      url: "/events/claim",
      headers: { ...authHeaders(), "x-floor-cluster": ["east", "east"] },
      payload: { tags: ["kind:agent"], limit: CLAIM_LIMIT },
    });
    const otherClaim = await claimForCluster("west");

    expect({ claimedIds: claimedIdsOf(response.result), otherIds: claimedIdsOf(otherClaim.result) }).toEqual({ claimedIds: [], otherIds: [dispatchId] });
  });

  it("returns nothing for a claim naming a paused cluster last seen beyond the live window", async () => {
    await registerCluster("east");
    await pauseCluster("east");
    await pool().query("update clusters set last_seen_at = $1 where id = $2", [STALE_SEEN, "east"]);
    await enqueueAgentDispatch("v3");

    const eastClaim = await claimForCluster("east");

    expect({ statusCode: eastClaim.statusCode, claimedIds: claimedIdsOf(eastClaim.result) }).toEqual({ statusCode: HTTP_NO_CONTENT, claimedIds: [] });
  });

  it("returns 204 and claims nothing when a paused cluster claims with its own cluster token", async () => {
    const eastHeaders = await createClusterHeaders("east");
    const westHeaders = await createClusterHeaders("west");
    await pauseCluster("east");
    const dispatchId = await enqueueAgentDispatch("v6");

    const eastClaim = await claimWithHeaders(eastHeaders);
    const westClaim = await claimWithHeaders(westHeaders);

    expect({
      eastStatus: eastClaim.statusCode,
      eastClaimedIds: claimedIdsOf(eastClaim.result),
      westStatus: westClaim.statusCode,
      westClaimedIds: claimedIdsOf(westClaim.result),
    }).toEqual({
      eastStatus: HTTP_NO_CONTENT,
      eastClaimedIds: [],
      westStatus: HTTP_OK,
      westClaimedIds: [dispatchId],
    });
  });
});

function isOkStatus(statusCode: number): boolean {
  return statusCode === HTTP_OK || statusCode === HTTP_NO_CONTENT;
}

async function createClusterHeaders(clusterId: string): Promise<Record<string, string>> {
  const { result } = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: clusterId, tags: ["kind:agent"] } });

  return { authorization: `Bearer ${result.token}` };
}

function registerCluster(clusterId: string) {
  return server().inject({ method: "PUT", url: `/clusters/${clusterId}`, headers: authHeaders(), payload: { tags: ["kind:agent"] } });
}

function pauseCluster(clusterId: string, headers: Record<string, string> = authHeaders()) {
  return server().inject({ method: "PUT", url: `/clusters/${clusterId}/paused`, headers, payload: { paused: true } });
}

function resumeCluster(clusterId: string, headers: Record<string, string> = authHeaders()) {
  return server().inject({ method: "PUT", url: `/clusters/${clusterId}/paused`, headers, payload: { paused: false } });
}

async function enqueueAgentDispatch(visitId: string): Promise<string> {
  const { result } = await injectJson<{ id: string }>(server(), {
    method: "POST",
    url: "/events",
    headers: authHeaders(),
    payload: { name: "station_run.dispatch", payload: { visitId }, tags: ["kind:agent"] },
  });

  return result.id;
}

function claimForCluster(clusterId: string) {
  return claimWithHeaders({ ...authHeaders(), "x-floor-cluster": clusterId });
}

function claimWithHeaders(headers: Record<string, string>) {
  return injectJson<ClaimedEvent[] | null>(server(), { method: "POST", url: "/events/claim", headers, payload: { tags: ["kind:agent"], limit: CLAIM_LIMIT } });
}

async function getClusters(): Promise<ClusterEntry[]> {
  const { result } = await injectJson<unknown>(server(), { method: "GET", url: "/clusters", headers: authHeaders() });

  return clusterEntriesOf(result);
}

async function getVersionClusters(): Promise<ClusterEntry[]> {
  const { result } = await injectJson<{ clusters: ClusterEntry[] }>(server(), { method: "GET", url: "/version", headers: authHeaders() });

  return result.clusters;
}

function clusterEntriesOf(payload: unknown): ClusterEntry[] {
  return Array.isArray(payload) ? (payload as ClusterEntry[]) : [];
}

function claimedIdsOf(events: ClaimedEvent[] | null): string[] {
  return Array.isArray(events) ? events.map((event) => event.id) : [];
}

function pausedMapOf(clusters: ClusterEntry[]): Record<string, boolean | undefined> {
  return Object.fromEntries(clusters.map((cluster) => [cluster.id, cluster.paused]));
}

function summaryOf(cluster: ClusterEntry | undefined): { id: string; paused?: boolean; lastSeenAt: string | null } | null {
  if (!cluster) return null;

  return { id: cluster.id, paused: cluster.paused, lastSeenAt: cluster.lastSeenAt ? new Date(cluster.lastSeenAt).toISOString() : null };
}
