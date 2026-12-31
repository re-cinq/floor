import { describe, expect, it } from "vitest";
import type { StationRunRecord } from "@floor/store";
import { workStarted } from "../test-fixtures.js";
import { mintVisitToken } from "../visit-token.js";
import { authHeaders, injectJson, setupTestServer, VISIT_TOKEN_SECRET } from "../test-server.js";

const { server, deps } = setupTestServer();

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const PAGE_LIMIT = 2;
const TOTAL_LOGS = 201;
const OVER_CAP_LIMIT = 250;
const FIXED_AT = new Date("2026-01-01T00:00:00Z");

async function seedLogs(visitId: string, count: number): Promise<void> {
  const batch = Array.from({ length: count }, (unused, index) => ({
    kind: "log" as const,
    body: { index: index + 1 },
    occurredAt: FIXED_AT,
  }));

  await deps().records.append(visitId, batch);
}

const DEADLINE = new Date("2026-01-01T01:00:00Z");

async function getRecords(visitId: string, query: string, headers: Record<string, string> = authHeaders()) {
  return injectJson<{ items: StationRunRecord[]; nextCursor: number | null }>(server(), {
    method: "GET",
    url: `/station-runs/${visitId}/records${query}`,
    headers,
  });
}

describe("GET /station-runs/{id}/records limit", () => {
  it.each(["0", "-1", "2.5", "abc", "", "Infinity", "1e400", "0x", "%20", "1&limit=2"])("answers 400 and never 500 when limit is %j", async (limit) => {
    const { visitId } = await workStarted(deps());

    await seedLogs(visitId, 1);
    const response = await getRecords(visitId, `?kind=log&limit=${limit}`);

    expect(response.statusCode).toBe(HTTP_BAD_REQUEST);
  });

  it("answers 50 records by default, pages with a valid limit, caps limit at 200, and answers null nextCursor on a partial page", async () => {
    const { visitId } = await workStarted(deps());

    await seedLogs(visitId, TOTAL_LOGS);

    const defaultPage = await getRecords(visitId, "?kind=log");
    const firstPage = await getRecords(visitId, `?kind=log&limit=${PAGE_LIMIT}`);
    const secondPage = await getRecords(visitId, `?kind=log&limit=${PAGE_LIMIT}&since=${firstPage.result.nextCursor}`);
    const cappedPage = await getRecords(visitId, `?kind=log&limit=${OVER_CAP_LIMIT}`);
    const partialPage = await getRecords(visitId, `?kind=log&limit=${PAGE_LIMIT}&since=${cappedPage.result.nextCursor}`);
    const emptyPage = await getRecords(visitId, `?kind=log&limit=${PAGE_LIMIT}&since=${TOTAL_LOGS}`);
    const { items: defaultItems, nextCursor: defaultNextCursor } = defaultPage.result;
    const { items: firstItems, nextCursor: firstNextCursor } = firstPage.result;
    const { items: secondItems } = secondPage.result;
    const { items: cappedItems, nextCursor: cappedNextCursor } = cappedPage.result;
    const { items: partialItems, nextCursor: partialNextCursor } = partialPage.result;
    const { items: emptyItems, nextCursor: emptyNextCursor } = emptyPage.result;

    expect({
      defaultStatus: defaultPage.statusCode,
      defaultCount: defaultItems.length,
      defaultNextCursor,
      firstSeqs: firstItems.map((record) => record.seq),
      firstNextCursor,
      secondSeqs: secondItems.map((record) => record.seq),
      cappedStatus: cappedPage.statusCode,
      cappedCount: cappedItems.length,
      cappedNextCursor,
      partialStatus: partialPage.statusCode,
      partialSeqs: partialItems.map((record) => record.seq),
      partialNextCursor,
      emptyStatus: emptyPage.statusCode,
      emptySeqs: emptyItems.map((record) => record.seq),
      emptyNextCursor,
    }).toEqual({
      defaultStatus: HTTP_OK,
      defaultCount: DEFAULT_LIMIT,
      defaultNextCursor: DEFAULT_LIMIT,
      firstSeqs: [1, 2],
      firstNextCursor: PAGE_LIMIT,
      secondSeqs: [3, 4],
      cappedStatus: HTTP_OK,
      cappedCount: MAX_LIMIT,
      cappedNextCursor: MAX_LIMIT,
      partialStatus: HTTP_OK,
      partialSeqs: [TOTAL_LOGS],
      partialNextCursor: null,
      emptyStatus: HTTP_OK,
      emptySeqs: [],
      emptyNextCursor: null,
    });
  });

  it.each([
    { caller: "no credential", headers: (): Record<string, string> => ({}) },
    { caller: "a made-up bearer", headers: (): Record<string, string> => ({ authorization: "Bearer made-up-token" }) },
    {
      caller: "a visit token signed with another secret",
      headers: (visitId: string): Record<string, string> => ({ authorization: `Bearer ${mintVisitToken(visitId, DEADLINE, "not-the-secret")}` }),
    },
  ])("answers 401 to $caller, with or without a limit", async ({ headers }) => {
    const { visitId } = await workStarted(deps());

    await seedLogs(visitId, 1);
    const plain = await getRecords(visitId, "?kind=log", headers(visitId));
    const badLimit = await getRecords(visitId, "?kind=log&limit=0", headers(visitId));

    expect([plain.statusCode, badLimit.statusCode]).toEqual([HTTP_UNAUTHORIZED, HTTP_UNAUTHORIZED]);
  });

  it("answers 403, not 400 or 500, to a visit token reading another visit's records with a bad limit", async () => {
    const { visitId } = await workStarted(deps());
    const otherVisit = { authorization: `Bearer ${mintVisitToken("00000000-0000-4000-8000-0000000000ff", DEADLINE, VISIT_TOKEN_SECRET)}` };

    await seedLogs(visitId, 1);
    const response = await getRecords(visitId, "?kind=log&limit=0", otherVisit);

    expect(response.statusCode).toBe(HTTP_FORBIDDEN);
  });
});
