import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryStores, type FloorEvent, type MemoryStores } from "@floor/store";
import { startMemoryFloor, type RunningFloor } from "../embed.js";
import { releaseSquatters, vacantPort } from "../port-fixtures.js";

const SERVICE_TOKEN = "cluster-delete-service-token";
const VISIT_TOKEN_SECRET = "cluster-delete-visit-token-secret";
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const FETCH_TIMEOUT_MS = 5000;
const OVERSIZED_ID_LENGTH = 2000;
const REVIEWER = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } };

let stores: MemoryStores;
let floor: RunningFloor;

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function call(method: string, path: string, headers: Record<string, string>, payload?: object): Promise<Response> {
  return fetch(`${floor.uri}${path}`, {
    method,
    headers: payload ? { ...headers, "content-type": "application/json" } : headers,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

async function createCluster(id: string): Promise<string> {
  const response = await call("POST", "/clusters", bearer(SERVICE_TOKEN), { id, tags: ["kind:agent"] });

  return ((await response.json()) as { token: string }).token;
}

async function deleteStatus(path: string, headers: Record<string, string>): Promise<number> {
  return (await call("DELETE", path, headers)).status;
}

function whatADeleteRemoves() {
  const { clusters, holdings } = stores.state.clusters;
  const { events } = stores.state.events;

  return {
    clusters: clusters.map((cluster) => cluster.id).toSorted(),
    holdings: holdings.map((holding) => holding.clusterId).toSorted(),
    pendingChanged: events
      .filter(isPendingChange)
      .map((event) => event.tags.join(","))
      .toSorted(),
  };
}

function isPendingChange(event: FloorEvent): boolean {
  return event.name === "agent_definition.changed" && event.ackedAt === null && event.deadAt === null && event.droppedAt === null;
}

describe("DELETE /clusters/{id} refusals write nothing", () => {
  let westToken: string;

  beforeEach(async () => {
    stores = createMemoryStores();
    floor = await startMemoryFloor(stores, { port: await vacantPort(), serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, holder: "cluster-delete-refusals" });
    await createCluster("east");
    westToken = await createCluster("west");
    await call("PUT", "/agent-definitions/reviewer", bearer(SERVICE_TOKEN), REVIEWER);
    await stores.clusters().recordHolding("east", "reviewer", REVIEWER);
  });

  afterEach(async () => {
    await floor.stop();
    await releaseSquatters();
  });

  it("refuses a caller with no credential or a made-up one with 401, and removes nothing", async () => {
    const before = whatADeleteRemoves();
    const statuses = [await deleteStatus("/clusters/east", {}), await deleteStatus("/clusters/east", bearer("made-up-token"))];

    expect({ statuses, after: whatADeleteRemoves() }).toEqual({ statuses: [HTTP_UNAUTHORIZED, HTTP_UNAUTHORIZED], after: before });
  });

  it("refuses another cluster's token deleting a cluster with 403, and removes nothing", async () => {
    const before = whatADeleteRemoves();
    const status = await deleteStatus("/clusters/east", bearer(westToken));

    expect({ status, after: whatADeleteRemoves(), before }).toEqual({
      status: HTTP_FORBIDDEN,
      after: before,
      before: { clusters: ["east", "west"], holdings: ["east"], pendingChanged: ["cluster:east", "cluster:west"] },
    });
  });

  it("answers 404 for an id that only resembles, climbs out of, or is too long to be a cluster's, and removes nothing", async () => {
    const before = whatADeleteRemoves();
    const paths = ["/clusters/EAST", "/clusters/eas", "/clusters/east%20", "/clusters/%2E%2E%2Fclusters%2Feast", "/clusters/east%25", `/clusters/${"e".repeat(OVERSIZED_ID_LENGTH)}`];
    const statuses = await Promise.all(paths.map((path) => deleteStatus(path, bearer(SERVICE_TOKEN))));

    expect({ statuses, after: whatADeleteRemoves() }).toEqual({ statuses: paths.map(() => HTTP_NOT_FOUND), after: before });
  });
});
