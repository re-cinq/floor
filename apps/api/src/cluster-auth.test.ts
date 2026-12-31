import { createHash } from "node:crypto";
import Hapi from "@hapi/hapi";
import { describe, expect, it } from "vitest";
import { CLUSTERS_TOO, registerAuth } from "./auth.js";

const TOKEN = "cluster-secret";
const hashOf = (token: string): string => createHash("sha256").update(token).digest("hex");

type ByTokenHash = (hash: string) => Promise<{ id: string; tags: string[]; registrableTags: string[] } | null>;

const storedCluster: ByTokenHash = async (hash) => (hash === hashOf(TOKEN) ? { id: "east", tags: ["kind:agent"], registrableTags: ["kind:agent"] } : null);

async function serverWithCluster(byTokenHash: ByTokenHash = storedCluster, reached: string[] = []): Promise<Hapi.Server> {
  const server = Hapi.server();

  registerAuth(server, {
    serviceToken: "service-secret",
    visitTokenSecret: "visit-secret",
    now: () => new Date("2026-01-01T00:00:00Z"),
    clusters: { byTokenHash },
  });
  server.route({
    method: "GET",
    path: "/open",
    options: { auth: CLUSTERS_TOO },
    handler: (request) => {
      reached.push(request.path);

      return request.auth.credentials;
    },
  });
  server.route({ method: "GET", path: "/closed", handler: () => "closed" });
  await server.initialize();

  return server;
}

const asCluster = (url: string, token = TOKEN) => ({ method: "GET" as const, url, headers: { authorization: `Bearer ${token}` } });

describe("cluster credentials", () => {
  it("names the cluster whose token hash is stored, on a route open to clusters", async () => {
    const response = await (await serverWithCluster()).inject(asCluster("/open"));

    expect(JSON.parse(response.payload)).toMatchObject({ kind: "cluster", clusterId: "east", scope: ["cluster"] });
  });

  it("closes every other route to a cluster token", async () => {
    const response = await (await serverWithCluster()).inject(asCluster("/closed"));

    expect(response.statusCode).toBe(403);
  });

  it("rejects a token no cluster holds", async () => {
    const response = await (await serverWithCluster()).inject(asCluster("/open", "unknown"));

    expect(response.statusCode).toBe(401);
  });

  it("refuses a caller with no authorization header on a route open to clusters", async () => {
    const response = await (await serverWithCluster()).inject({ method: "GET", url: "/open" });

    expect(response.statusCode).toBe(401);
  });

  it("refuses, and never reaches the handler, when the cluster lookup fails", async () => {
    const reached: string[] = [];
    const failing: ByTokenHash = () => Promise.reject(new Error("database is down"));
    const response = await (await serverWithCluster(failing, reached)).inject(asCluster("/open"));

    expect({ refused: response.statusCode >= 400, reached }).toEqual({ refused: true, reached: [] });
  });
});
