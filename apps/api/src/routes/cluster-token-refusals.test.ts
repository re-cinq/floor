import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, pool } = setupTestServer();

const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const REPORTED_BODY = { settings: { model: "m", prompt: "p", image: "agent:1" } };

function bearerHeaders(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function createCluster(clusterId: string, tags: string[]): Promise<string> {
  const created = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: clusterId, tags } });

  return created.result.token;
}

async function statusOf(method: "POST" | "PUT", url: string, headers: Record<string, string>, payload: object): Promise<number> {
  const response = await server().inject({ method, url, headers, payload });

  return response.statusCode;
}

async function clusterRows(): Promise<{ id: string; tags: string[] }[]> {
  const { rows } = await pool().query<{ id: string; tags: string[] }>("select id, tags from clusters order by id");

  return rows;
}

describe("per-cluster token refusals write nothing", () => {
  it("refuses POST /clusters to a caller with no credential or a made-up one, and creates no cluster", async () => {
    const statuses = await Promise.all([
      statusOf("POST", "/clusters", {}, { id: "east", tags: ["kind:agent"] }),
      statusOf("POST", "/clusters", bearerHeaders("made-up-token"), { id: "east", tags: ["kind:agent"] }),
    ]);

    expect({ statuses, rows: await clusterRows() }).toEqual({ statuses: [HTTP_UNAUTHORIZED, HTTP_UNAUTHORIZED], rows: [] });
  });

  it("refuses POST /clusters with a missing, empty or wrongly typed id or tags, and creates no cluster", async () => {
    const statuses = await Promise.all([
      statusOf("POST", "/clusters", authHeaders(), { tags: ["kind:agent"] }),
      statusOf("POST", "/clusters", authHeaders(), { id: "", tags: ["kind:agent"] }),
      statusOf("POST", "/clusters", authHeaders(), { id: "east" }),
      statusOf("POST", "/clusters", authHeaders(), { id: "east", tags: "kind:agent" }),
      statusOf("POST", "/clusters", authHeaders(), { id: 7, tags: ["kind:agent"] }),
    ]);

    expect({ statuses, rows: await clusterRows() }).toEqual({ statuses: statuses.map(() => HTTP_BAD_REQUEST), rows: [] });
  });

  it("writes nothing when PUT /clusters/{id} refuses a cluster token another id or tags beyond its own", async () => {
    const headers = bearerHeaders(await createCluster("east", ["kind:agent"]));
    const statuses = [
      await statusOf("PUT", "/clusters/west", headers, { tags: ["kind:agent"] }),
      await statusOf("PUT", "/clusters/east", headers, { tags: ["kind:agent", "team:red"], build: "hijack" }),
    ];
    const { rows } = await pool().query<{ build: string | null }>("select build from clusters where id = $1", ["east"]);

    expect({ statuses, clusters: await clusterRows(), eastBuild: rows[0]?.build ?? null }).toEqual({
      statuses: [HTTP_FORBIDDEN, HTTP_FORBIDDEN],
      clusters: [{ id: "east", tags: ["kind:agent"] }],
      eastBuild: null,
    });
  });

  it("refuses an unknown token on PUT /clusters/{id}, and the cluster it names stays unregistered", async () => {
    const status = await statusOf("PUT", "/clusters/east", bearerHeaders("made-up-token"), { tags: ["kind:agent"] });

    expect({ status, rows: await clusterRows() }).toEqual({ status: HTTP_UNAUTHORIZED, rows: [] });
  });

  it("queues nothing when a cluster token posts a report for another cluster", async () => {
    const headers = bearerHeaders(await createCluster("east", ["kind:agent"]));
    const status = await statusOf("POST", "/events", headers, {
      name: "agent_definition.reported",
      payload: { clusterId: "west", definitionId: "reviewer", body: REPORTED_BODY },
    });
    const { rows } = await pool().query("select id from events where name = $1", ["agent_definition.reported"]);

    expect({ status, queued: rows.length }).toEqual({ status: HTTP_FORBIDDEN, queued: 0 });
  });
});
