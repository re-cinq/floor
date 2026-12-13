import { definitionHash } from "@re-cinq/floor-assembly-lines";
import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, pool, loop } = setupTestServer();

const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const CLAIM_LIMIT = 10;
const TIMEOUT_MINUTES = 30;

const REVIEWER = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: TIMEOUT_MINUTES } };
const REVIEWER_V2 = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change twice.", image: "agent:1", timeoutMinutes: TIMEOUT_MINUTES } };
const CODER = { settings: { model: "claude-sonnet-4-6", prompt: "Write the fix.", image: "agent:1", timeoutMinutes: TIMEOUT_MINUTES } };

interface ClaimedEvent {
  id: string;
  name: string;
  payload: { id: string; hash: string };
}

function withToken(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function mintClusterToken(clusterId: string): Promise<string> {
  const { result } = await injectJson<{ token: string }>(server(), {
    method: "POST",
    url: "/clusters",
    headers: authHeaders(),
    payload: { id: clusterId, tags: ["kind:agent"] },
  });

  return result.token;
}

async function registerCluster(clusterId: string, headers: Record<string, string> = authHeaders(), build?: string): Promise<number> {
  const { statusCode } = await server().inject({
    method: "PUT",
    url: `/clusters/${clusterId}`,
    headers,
    payload: { tags: ["kind:agent"], build },
  });

  return statusCode;
}

async function deleteCluster(clusterId: string, headers: Record<string, string> = authHeaders()): Promise<number> {
  const { statusCode } = await server().inject({
    method: "DELETE",
    url: `/clusters/${clusterId}`,
    headers,
  });

  return statusCode;
}

async function putDefinition(id: string, body: object): Promise<void> {
  await server().inject({ method: "PUT", url: `/agent-definitions/${id}`, headers: authHeaders(), payload: body });
}

async function claimFor(clusterId: string): Promise<{ status: number; events: ClaimedEvent[] }> {
  const { statusCode, payload } = await server().inject({
    method: "POST",
    url: "/events/claim",
    headers: { ...authHeaders(), "x-worker-id": clusterId },
    payload: { tags: ["kind:agent", `cluster:${clusterId}`], limit: CLAIM_LIMIT },
  });

  return {
    status: statusCode,
    events: statusCode === HTTP_OK ? (JSON.parse(payload) as ClaimedEvent[]) : [],
  };
}

async function reportHolding(clusterId: string, definitionId: string, body: object): Promise<void> {
  await server().inject({
    method: "POST",
    url: "/events",
    headers: authHeaders(),
    payload: { name: "agent_definition.reported", payload: { clusterId, definitionId, body } },
  });
  await loop().pass();
}

async function non401GuardedRoutes(clusterId: string, token: string): Promise<{ route: string; status: number }[]> {
  const guarded = server().table().filter((route) => Boolean(route.settings.auth));
  const probed = await Promise.all(
    guarded.map(async (route) => {
      const pathWithId = route.path.replaceAll("{id}", clusterId);
      const url = pathWithId.replaceAll(/\{[a-z]+\}/g, "placeholder");
      const { statusCode } = await server().inject({ method: route.method, url, headers: withToken(token) });

      return { route: `${route.method.toUpperCase()} ${route.path}`, status: statusCode };
    }),
  );

  return probed.filter((entry) => entry.status !== HTTP_UNAUTHORIZED);
}

async function presenceClusterIds(definitionId: string): Promise<string[]> {
  const { result } = await injectJson<Record<string, { clusters: { id: string }[] } | undefined>>(server(), {
    method: "GET",
    url: "/agent-definitions/presence",
    headers: authHeaders(),
  });
  const entry = result[definitionId];

  return entry ? entry.clusters.map((cluster) => cluster.id) : [];
}

async function holdingClusterIds(definitionId: string): Promise<string[]> {
  const { result } = await injectJson<{ items: { clusterId: string }[] }>(server(), {
    method: "GET",
    url: `/agent-definitions/${definitionId}/clusters`,
    headers: authHeaders(),
  });

  return result.items.map((holding) => holding.clusterId);
}

async function reregisterOutcome(eastToken: string) {
  const selfRegisterAfterDelete = await registerCluster("east", withToken(eastToken), "after-delete");
  const { rows: rowsAfterSelfRegister } = await pool().query<{ id: string }>("select id from clusters order by id");
  const clustersAfterDelete = await versionClusters();
  const serviceReregister = await registerCluster("east", authHeaders(), "re-added");

  return {
    selfRegisterAfterDelete,
    rowsAfterSelfRegister,
    clustersAfterDelete,
    serviceReregister,
    clustersAfterReregister: await versionClusters(),
  };
}

async function versionClusters(): Promise<{ id: string; build: string | null }[]> {
  const { result } = await injectJson<{ clusters: { id: string; build: string | null }[] }>(server(), { method: "GET", url: "/version" });

  return result.clusters.map(({ id, build }) => ({ id, build }));
}

describe("DELETE /clusters/{id}", () => {
  it("removes the cluster for a service token, answers 404 when unknown, refuses a cluster token, stops the cluster token with 401 on every route without recreating the cluster, and lets the service token register it again", async () => {
    const eastToken = await mintClusterToken("east");
    const statuses = {
      registerBeforeDelete: await registerCluster("east", withToken(eastToken), "v1"),
      clusterDeleteStatus: await deleteCluster("east", withToken(eastToken)),
      unknownDeleteStatus: await deleteCluster("unknown"),
      deleteStatus: await deleteCluster("east"),
      secondDeleteStatus: await deleteCluster("east"),
    };
    const nonUnauthorized = await non401GuardedRoutes("east", eastToken);
    const reregistered = await reregisterOutcome(eastToken);

    expect({
      ...statuses,
      nonUnauthorized,
      ...reregistered,
    }).toEqual({
      registerBeforeDelete: HTTP_NO_CONTENT,
      clusterDeleteStatus: HTTP_FORBIDDEN,
      unknownDeleteStatus: HTTP_NOT_FOUND,
      deleteStatus: HTTP_NO_CONTENT,
      secondDeleteStatus: HTTP_NOT_FOUND,
      nonUnauthorized: [],
      selfRegisterAfterDelete: HTTP_UNAUTHORIZED,
      rowsAfterSelfRegister: [],
      clustersAfterDelete: [],
      serviceReregister: HTTP_NO_CONTENT,
      clustersAfterReregister: [{ id: "east", build: "re-added" }],
    });
  });

  it("drops pending agent_definition.changed events for the removed cluster, writes no event for new versions, and excludes it from presence", async () => {
    await registerCluster("east");
    await registerCluster("west");
    await putDefinition("reviewer", REVIEWER);
    await putDefinition("coder", CODER);
    await reportHolding("east", "reviewer", REVIEWER);
    await reportHolding("west", "reviewer", REVIEWER);

    const afterDelete = {
      deleteStatus: await deleteCluster("east"),
      eastClaimAfterDelete: await claimFor("east"),
      westClaimedIdsAfterDelete: (await claimFor("west")).events.map((event) => event.payload.id),
    };

    await putDefinition("reviewer", REVIEWER_V2);
    const eastClaimAfterUpdate = await claimFor("east");
    const westClaimAfterUpdate = await claimFor("west");
    const reviewerPresenceClusters = await presenceClusterIds("reviewer");

    expect({
      ...afterDelete,
      eastClaimAfterUpdate,
      westClaimAfterUpdate: westClaimAfterUpdate.events.map((event) => ({
        name: event.name,
        id: event.payload.id,
        hash: event.payload.hash,
      })),
      reviewerPresenceClusters,
    }).toEqual({
      deleteStatus: HTTP_NO_CONTENT,
      eastClaimAfterDelete: { status: HTTP_NO_CONTENT, events: [] },
      westClaimedIdsAfterDelete: ["reviewer", "coder"],
      eastClaimAfterUpdate: { status: HTTP_NO_CONTENT, events: [] },
      westClaimAfterUpdate: [{ name: "agent_definition.changed", id: "reviewer", hash: definitionHash(REVIEWER_V2) }],
      reviewerPresenceClusters: ["west"],
    });
  });

  it("removes the deleted cluster's holdings rows while leaving other clusters' holdings intact", async () => {
    await registerCluster("east");
    await registerCluster("west");
    await putDefinition("reviewer", REVIEWER);
    await reportHolding("east", "reviewer", REVIEWER);
    await reportHolding("west", "reviewer", REVIEWER);

    const deleteStatus = await deleteCluster("east");
    const clusterIds = await holdingClusterIds("reviewer");
    const { rows } = await pool().query<{ clusterId: string }>(
      'select cluster_id as "clusterId" from cluster_agent_definitions order by cluster_id',
    );

    expect({ deleteStatus, clusterIds, remainingRows: rows }).toEqual({
      deleteStatus: HTTP_NO_CONTENT,
      clusterIds: ["west"],
      remainingRows: [{ clusterId: "west" }],
    });
  });
});
