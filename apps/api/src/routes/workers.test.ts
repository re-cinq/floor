import { describe, expect, it } from "vitest";
import { VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const { server } = setupTestServer();

const VISIT_DEADLINE = new Date("2026-01-01T01:00:00Z");

describe("GET /workers", () => {
  it.each([
    { label: "no bearer token", headers: undefined, status: 401 },
    { label: "a visit token", headers: { authorization: `Bearer ${mintVisitToken("visit-1", VISIT_DEADLINE, VISIT_TOKEN_SECRET)}` }, status: 403 },
  ])("answers $status for $label", async ({ headers, status }) => {
    const response = await injectJson(server(), { method: "GET", url: "/workers", headers });

    expect(response.statusCode).toBe(status);
  });

  it("lists station:fetch-issue with its worker and the claim time after an empty claim answered 204", async () => {
    const claim = await injectJson(server(), {
      method: "POST",
      url: "/events/claim",
      headers: { ...authHeaders(), "x-worker-id": "worker-1" },
      payload: { tags: ["station:fetch-issue"], limit: 1 },
    });
    const workers = await injectJson(server(), { method: "GET", url: "/workers", headers: authHeaders() });

    expect({ claimed: claim.statusCode, status: workers.statusCode, workers: workers.result }).toEqual({
      claimed: 204,
      status: 200,
      workers: [{ tag: "station:fetch-issue", claimedBy: "worker-1", lastClaimAt: "2026-01-01T00:00:00.000Z" }],
    });
  });

  it("lists no workers after a claim with no tags", async () => {
    await injectJson(server(), { method: "POST", url: "/events/claim", headers: { ...authHeaders(), "x-worker-id": "worker-1" }, payload: { tags: [], limit: 1 } });
    const workers = await injectJson(server(), { method: "GET", url: "/workers", headers: authHeaders() });

    expect({ status: workers.statusCode, workers: workers.result }).toEqual({ status: 200, workers: [] });
  });
});
