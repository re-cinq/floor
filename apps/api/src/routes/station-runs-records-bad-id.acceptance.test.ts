import { describe, expect, it } from "vitest";
import type { RecordsPage } from "@floor/store";
import { workStarted } from "../test-fixtures.js";
import { authHeaders, injectJson, setupTestServer, VISIT_TOKEN_SECRET } from "../test-server.js";
import { mintVisitToken } from "../visit-token.js";

const { server, deps } = setupTestServer();

const HTTP_OK = 200;
const ABSENT_VISIT_UUID = "00000000-0000-4000-8000-000000000000";
const RECORDED_AT = new Date("2026-01-01T00:00:00Z");
const TOKEN_DEADLINE = new Date("2026-01-01T01:00:00Z");

async function readRecords(visitId: string) {
  return injectJson<RecordsPage>(server(), {
    method: "GET",
    url: `/station-runs/${visitId}/records?kind=log`,
    headers: authHeaders(),
  });
}

describe("GET /station-runs/{id}/records for an id that names no visit", () => {
  it("answers 200 with an empty items list and null nextCursor for a non-UUID id and an absent UUID, while listing a real visit's records", async () => {
    const { visitId } = await workStarted(deps());

    await deps().records.append(visitId, [{ kind: "log", body: { line: "one" }, occurredAt: RECORDED_AT }]);

    const malformed = await readRecords("not-a-uuid");
    const absent = await readRecords(ABSENT_VISIT_UUID);
    const present = await readRecords(visitId);
    const { items: records, nextCursor } = present.result;

    expect({
      malformed: { statusCode: malformed.statusCode, result: malformed.result },
      absent: { statusCode: absent.statusCode, result: absent.result },
      present: {
        statusCode: present.statusCode,
        items: records.map((record) => ({ visitId: record.visitId, kind: record.kind, seq: record.seq, body: record.body })),
        nextCursor,
      },
    }).toEqual({
      malformed: { statusCode: HTTP_OK, result: { items: [], nextCursor: null } },
      absent: { statusCode: HTTP_OK, result: { items: [], nextCursor: null } },
      present: {
        statusCode: HTTP_OK,
        items: [{ visitId, kind: "log", seq: 1, body: { line: "one" } }],
        nextCursor: null,
      },
    });
  });
});

describe("GET /station-runs/{id}/records for a non-UUID id, refused before the empty page", () => {
  const NON_UUID = "not-a-uuid";

  async function statusFor(query: string, headers: Record<string, string>) {
    const response = await server().inject({ method: "GET", url: `/station-runs/${NON_UUID}/records${query}`, headers });

    return response.statusCode;
  }

  it("answers 401 to a made-up bearer", async () => {
    expect(await statusFor("?kind=log", { authorization: "Bearer made-up" })).toBe(401);
  });

  it("answers 403 to a visit token of another visit", async () => {
    const { visitId } = await workStarted(deps());
    const token = mintVisitToken(visitId, TOKEN_DEADLINE, VISIT_TOKEN_SECRET);

    expect(await statusFor("?kind=log", { authorization: `Bearer ${token}` })).toBe(403);
  });

  it.each([
    { label: "no kind", query: "" },
    { label: "an unknown kind", query: "?kind=nonsense" },
    { label: "a since that is not a number", query: "?kind=log&since=abc" },
  ])("answers 400 to $label", async ({ query }) => {
    expect(await statusFor(query, authHeaders())).toBe(400);
  });
});
