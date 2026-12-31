import { createHash } from "node:crypto";
import type { Server } from "@hapi/hapi";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import { describe, expect, it } from "vitest";
import { workStarted } from "../test-fixtures.js";
import { SERVICE_TOKEN, authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, loop, pool } = setupTestServer();

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_NO_CONTENT = 204;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const CLAIM_LIMIT = 10;
const TIMEOUT_MINUTES = 30;

const REVIEWER = {
  settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: TIMEOUT_MINUTES },
};

const OPEN_TO_A_CLUSTER = [
  "GET /agent-definitions/{id}/recipes",
  "GET /clusters/{id}/repository-secret-changes",
  "GET /station-runs/{id}/brief",
  "POST /clusters/{id}/repository-secret-changes/{changeId}/settled",
  "POST /events",
  "POST /events/claim",
  "POST /events/{id}/ack",
  "POST /events/{id}/fail",
  "PUT /clusters/{id}",
  "PUT /clusters/{id}/repository-secrets",
];

interface ClaimedEvent {
  id: string;
  name: string;
  claimedBy: string | null;
  payload: Record<string, unknown>;
}

function sha256Hex(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function bearerHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function createCluster(clusterId: string, tags: string[]): Promise<string> {
  const response = await injectJson<{ token?: string }>(server(), {
    method: "POST",
    url: "/clusters",
    headers: authHeaders(),
    payload: { id: clusterId, tags },
  });

  if (response.statusCode !== HTTP_OK && response.statusCode !== HTTP_CREATED) {
    throw new Error(`POST /clusters ${clusterId} returned ${response.statusCode}`);
  }

  const { token } = response.result;

  if (!token) throw new Error(`POST /clusters ${clusterId} returned no token`);

  return token;
}

function guardedRoutes(floor: Server) {
  return floor.table().filter((route) => Boolean(route.settings.auth));
}

function routePath(template: string, clusterId: string): string {
  return template.replaceAll("{id}", clusterId).replaceAll(/\{[a-z]+\}/g, "anything");
}

async function postStatus(url: string, headers: Record<string, string>, payload?: object): Promise<number> {
  const response = await server().inject({ method: "POST", url, headers, payload });

  return response.statusCode;
}

async function putStatus(url: string, headers: Record<string, string>, payload: object): Promise<number> {
  const response = await server().inject({ method: "PUT", url, headers, payload });

  return response.statusCode;
}

async function refusalStatuses(headers: Record<string, string>, runId: string, visitId: string): Promise<number[]> {
  return Promise.all([
    postStatus("/assembly-lines/line/start", headers, { repo: "r", startItems: {} }),
    postStatus(`/assembly-runs/${runId}/cancel`, headers),
    putStatus("/agent-definitions/reviewer", headers, REVIEWER),
    postStatus("/clusters", headers, { id: "west", tags: ["kind:agent"] }),
    postStatus("/events", headers, { name: "agent_definition.reported", payload: { clusterId: "west", definitionId: "reviewer", body: REVIEWER } }),
    postStatus("/events", headers, { name: "station_run.reported", payload: { visitId, outcome: "success" } }),
  ]);
}

async function claimForEast(eastHeaders: Record<string, string>) {
  await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "visit-red" }, tags: ["kind:agent", "team:red"] });
  await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "visit-blue" }, tags: ["kind:agent", "team:blue"] });

  const eastClaim = await injectJson<ClaimedEvent[] | null>(server(), {
    method: "POST",
    url: "/events/claim",
    headers: { ...eastHeaders, "x-worker-id": "spoofed-worker" },
    payload: { tags: ["kind:agent", "team:blue", "team:red", "cluster:west", "cluster:east"], limit: CLAIM_LIMIT },
  });
  const secondEastStatus = await postStatus("/events/claim", eastHeaders, {
    tags: ["kind:agent", "team:red", "cluster:west"],
    limit: CLAIM_LIMIT,
  });

  return { eastStatus: eastClaim.statusCode, eastClaimed: eastClaim.result, secondEastStatus };
}

async function claimWestAndRefuseEast(eastHeaders: Record<string, string>) {
  const westToken = await createCluster("west", ["kind:agent", "team:red"]);
  const westClaim = await injectJson<ClaimedEvent[] | null>(server(), {
    method: "POST",
    url: "/events/claim",
    headers: bearerHeaders(westToken),
    payload: { tags: ["kind:agent", "team:red"], limit: 1 },
  });
  const westEvents = westClaim.result ?? [];
  const westEventId = westEvents.length > 0 ? westEvents[0].id : "missing";
  const foreignRefusals = await ackAndFailStatuses(westEventId, eastHeaders);
  const waitingEvent = await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: "visit-other" }, tags: ["kind:agent", "cluster:west"] });
  const waitingRefusals = await ackAndFailStatuses(waitingEvent.id, eastHeaders);

  return {
    westStatus: westClaim.statusCode,
    westClaimedBy: westEvents.length > 0 ? westEvents[0].claimedBy : null,
    refusals: [...foreignRefusals, ...waitingRefusals],
    stillClaimed: await deps().events.get(westEventId),
  };
}

async function ackAndFailStatuses(eventId: string, headers: Record<string, string>): Promise<number[]> {
  return Promise.all([
    postStatus(`/events/${eventId}/ack`, headers),
    postStatus(`/events/${eventId}/fail`, headers, { error: "hijack", permanent: false }),
  ]);
}

async function runClusterLoop(clusterId: string, headers: Record<string, string>) {
  const claimed = await injectJson<ClaimedEvent[] | null>(server(), {
    method: "POST",
    url: "/events/claim",
    headers,
    payload: { tags: ["kind:agent", `cluster:${clusterId}`], limit: CLAIM_LIMIT },
  });
  const events = claimed.result ?? [];
  const changedEventId = events.length > 0 ? events[0].id : "missing";
  const recipes = await injectJson<{ id: string; hash: string; recipes: unknown[] }>(server(), {
    method: "GET",
    url: "/agent-definitions/reviewer/recipes",
    headers,
  });
  const reportedStatus = await postStatus("/events", headers, {
    name: "agent_definition.reported",
    payload: { clusterId, definitionId: "reviewer", body: REVIEWER },
  });
  const ackedStatus = await postStatus(`/events/${changedEventId}/ack`, headers);

  return {
    claimStatus: claimed.statusCode,
    claimed: events,
    recipesStatus: recipes.statusCode,
    recipes: recipes.result,
    reportedStatus,
    ackedStatus,
  };
}

async function runServiceLoop(): Promise<number[]> {
  const serviceHeaders = bearerHeaders(SERVICE_TOKEN);
  const registeredStatus = await putStatus("/clusters/legacy", serviceHeaders, { tags: ["kind:agent"] });
  const claim = await injectJson<ClaimedEvent[] | null>(server(), {
    method: "POST",
    url: "/events/claim",
    headers: { ...serviceHeaders, "x-worker-id": "legacy" },
    payload: { tags: ["kind:agent", "cluster:legacy"], limit: CLAIM_LIMIT },
  });
  const events = claim.result ?? [];
  const eventId = events.length > 0 ? events[0].id : "missing";
  const ackStatus = await postStatus(`/events/${eventId}/ack`, serviceHeaders);

  return [registeredStatus, claim.statusCode, ackStatus];
}

describe("per-cluster tokens", () => {
  it("POST /clusters answers a token once, stores only its SHA-256 hash, and refuses a duplicate id with 409", async () => {
    const created = await injectJson<{ token?: string }>(server(), {
      method: "POST",
      url: "/clusters",
      headers: authHeaders(),
      payload: { id: "east", tags: ["kind:agent", "team:blue"] },
    });
    const token = created.result.token ?? "";
    const { rows } = await pool().query<Record<string, unknown>>("select * from clusters where id = $1", ["east"]);
    const duplicateStatus = await postStatus("/clusters", authHeaders(), { id: "east", tags: ["kind:agent"] });

    expect({
      accepted: created.statusCode === HTTP_OK || created.statusCode === HTTP_CREATED,
      hasToken: token.length > 0,
      rowCount: rows.length,
      tokenHash: rows.length === 1 ? rows[0].token_hash : null,
      rawTokenLeaked: rows.length === 1 && token.length > 0 ? JSON.stringify(rows[0]).includes(token) : false,
      duplicateStatus,
    }).toEqual({
      accepted: true,
      hasToken: true,
      rowCount: 1,
      tokenHash: sha256Hex(token),
      rawTokenLeaked: false,
      duplicateStatus: HTTP_CONFLICT,
    });
  });

  it("refuses a cluster token on starting or cancelling a run, putting an agent definition, creating a cluster, foreign posts, and every route outside the cluster scope", async () => {
    const token = await createCluster("east", ["kind:agent"]);
    const headers = bearerHeaders(token);
    const { runId, visitId } = await workStarted(deps());

    await server().inject({ method: "PUT", url: "/agent-definitions/reviewer", headers: authHeaders(), payload: REVIEWER });

    const refusals = await refusalStatuses(headers, runId, visitId);
    const probed = await Promise.all(
      guardedRoutes(server()).map(async (route) => {
        const response = await server().inject({ method: route.method, url: routePath(route.path, "east"), headers });

        return {
          signature: `${route.method.toUpperCase()} ${route.path}`,
          outOfScope: response.statusCode === HTTP_FORBIDDEN && response.payload.includes("Insufficient scope"),
        };
      }),
    );

    expect({
      refusals,
      openRoutes: probed.filter((entry) => !entry.outOfScope).map((entry) => entry.signature).toSorted(),
    }).toEqual({
      refusals: [HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN],
      openRoutes: OPEN_TO_A_CLUSTER,
    });
  });

  it("refuses a cluster token registering another id or tags beyond its own, and accepts its own id and allowed tags", async () => {
    const token = await createCluster("east", ["kind:agent", "team:blue"]);
    const headers = bearerHeaders(token);

    const statuses = await Promise.all([
      putStatus("/clusters/west", headers, { tags: ["kind:agent"] }),
      putStatus("/clusters/east", headers, { tags: ["kind:agent", "team:red"] }),
      putStatus("/clusters/east", headers, { tags: ["kind:agent", "cluster:west"] }),
      putStatus("/clusters/east", headers, { tags: ["kind:agent", "cluster:east"] }),
      putStatus("/clusters/east", headers, { tags: ["kind:agent", "team:blue", "cluster:east"] }),
    ]);

    expect(statuses).toEqual([HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_NO_CONTENT, HTTP_NO_CONTENT]);
  });

  it("cuts claim tags to the cluster's own, stamps claimed_by as cluster:<id>, and refuses ack or fail for another cluster's or waiting event", async () => {
    const eastToken = await createCluster("east", ["kind:agent", "team:blue"]);
    const eastHeaders = bearerHeaders(eastToken);
    const eastResult = await claimForEast(eastHeaders);
    const westResult = await claimWestAndRefuseEast(eastHeaders);

    expect({ ...eastResult, ...westResult }).toMatchObject({
      eastStatus: HTTP_OK,
      eastClaimed: [{ claimedBy: "cluster:east", payload: { visitId: "visit-blue" } }],
      secondEastStatus: HTTP_NO_CONTENT,
      westStatus: HTTP_OK,
      westClaimedBy: "cluster:west",
      refusals: [HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN, HTTP_FORBIDDEN],
      stillClaimed: { claimedBy: "cluster:west", ackedAt: null, lastError: null, attempts: 0 },
    });
  });

  it("runs the cluster agent happy path (register, claim, recipes, report holding, ack) with a cluster token while keeping the service token working", async () => {
    const eastToken = await createCluster("east", ["kind:agent"]);
    const eastHeaders = bearerHeaders(eastToken);

    await server().inject({ method: "PUT", url: "/agent-definitions/reviewer", headers: authHeaders(), payload: REVIEWER });

    const registeredStatus = await putStatus("/clusters/east", eastHeaders, { tags: ["kind:agent", "cluster:east"], build: "abc123" });
    const eastLoop = await runClusterLoop("east", eastHeaders);

    await loop().pass();
    const presence = await injectJson<Record<string, { state: string }>>(server(), {
      method: "GET",
      url: "/agent-definitions/presence",
      headers: authHeaders(),
    });
    const legacyStatuses = await runServiceLoop();

    expect({
      registeredStatus,
      ...eastLoop,
      presence: presence.result,
      legacyStatuses,
    }).toMatchObject({
      registeredStatus: HTTP_NO_CONTENT,
      claimStatus: HTTP_OK,
      claimed: [{ name: "agent_definition.changed", claimedBy: "cluster:east", payload: { id: "reviewer", hash: definitionHash(REVIEWER) } }],
      recipesStatus: HTTP_OK,
      recipes: { id: "reviewer", hash: definitionHash(REVIEWER), recipes: [{ variant: null, settings: REVIEWER.settings }] },
      reportedStatus: HTTP_CREATED,
      ackedStatus: HTTP_NO_CONTENT,
      presence: { reviewer: { state: "all" } },
      legacyStatuses: [HTTP_NO_CONTENT, HTTP_OK, HTTP_NO_CONTENT],
    });
  });
});
