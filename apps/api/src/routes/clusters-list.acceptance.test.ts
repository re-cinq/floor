import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, pool } = setupTestServer();

const SERVER_NOW = "2026-01-01T00:00:00.000Z";
const STALE_SEEN = new Date("2025-12-31T23:50:00Z");
const AGENT_TAGS = ["kind:agent"];
const EAST_TAGS = ["kind:agent", "gpu"];

interface ListedCluster {
  id: string;
}

describe("GET /clusters", () => {
  it("lists east live, west seen ten minutes ago and north created but never seen, each with its tags and registeredAt, while GET /version lists only east", async () => {
    await injectJson(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: "north", tags: AGENT_TAGS } });
    await registerCluster("east", EAST_TAGS);
    await registerCluster("west", AGENT_TAGS);
    await pool().query("update clusters set last_seen_at = $1 where id = $2", [STALE_SEEN, "west"]);

    const clusters = await getJson<unknown>("/clusters");
    const version = await getJson<{ clusters: ListedCluster[] }>("/version");

    expect({ clusters, versionIds: version.clusters.map(({ id }) => id) }).toEqual({
      clusters: [
        { id: "east", tags: EAST_TAGS, registeredAt: SERVER_NOW, lastSeenAt: SERVER_NOW, live: true, paused: false, build: null, subsystem: null, models: null, ownToken: false },
        { id: "north", tags: AGENT_TAGS, registeredAt: SERVER_NOW, lastSeenAt: null, live: false, paused: false, build: null, subsystem: null, models: null, ownToken: true },
        { id: "west", tags: AGENT_TAGS, registeredAt: SERVER_NOW, lastSeenAt: STALE_SEEN.toISOString(), live: false, paused: false, build: null, subsystem: null, models: null, ownToken: false },
      ],
      versionIds: ["east"],
    });
  });
});

function registerCluster(clusterId: string, tags: string[]) {
  return server().inject({ method: "PUT", url: `/clusters/${clusterId}`, headers: authHeaders(), payload: { tags } });
}

async function getJson<T>(url: string): Promise<T> {
  const { rawPayload } = await injectJson(server(), { method: "GET", url, headers: authHeaders() });

  return JSON.parse(rawPayload.toString()) as T;
}
