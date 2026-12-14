import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server } = setupTestServer();

const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;

async function createCluster(clusterId: string): Promise<string> {
  const created = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: clusterId, tags: ["kind:agent"] } });

  return created.result.token;
}

async function rotateStatus(clusterId: string, headers: Record<string, string>, payload?: object): Promise<number> {
  const response = await server().inject({ method: "POST", url: `/clusters/${clusterId}/token`, headers, payload });

  return response.statusCode;
}

describe("POST /clusters/{id}/token refusals", () => {
  it("answers 404 for an unknown cluster id", async () => {
    expect(await rotateStatus("nowhere", authHeaders())).toBe(HTTP_NOT_FOUND);
  });

  it("answers 400 for a revokePrevious that is the string yes", async () => {
    await createCluster("east");

    expect(await rotateStatus("east", authHeaders(), { revokePrevious: "yes" })).toBe(HTTP_BAD_REQUEST);
  });

  it("answers 403 to east's own token", async () => {
    const token = await createCluster("east");

    expect(await rotateStatus("east", { authorization: `Bearer ${token}` })).toBe(HTTP_FORBIDDEN);
  });

  it("answers 401 with no token", async () => {
    await createCluster("east");

    expect(await rotateStatus("east", {})).toBe(HTTP_UNAUTHORIZED);
  });
});
