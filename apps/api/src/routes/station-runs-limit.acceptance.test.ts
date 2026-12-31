import { describe, expect, it } from "vitest";
import type { StationRunRecord } from "@floor/store";
import { workStarted } from "../test-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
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

async function getRecords(visitId: string, query: string) {
  return injectJson<{ items: StationRunRecord[]; nextCursor: number | null }>(server(), {
    method: "GET",
    url: `/station-runs/${visitId}/records${query}`,
    headers: authHeaders(),
  });
}

describe("GET /station-runs/{id}/records limit", () => {
  it.each(["0", "-1", "2.5", "abc"])("answers 400 and never 500 when limit is %s", async (limit) => {
    const { visitId } = await workStarted(deps());

    await seedLogs(visitId, 1);
    const response = await getRecords(visitId, `?kind=log&limit=${limit}`);

    expect(response.statusCode).toBe(HTTP_BAD_REQUEST);
  });

  it("answers 50 records by default, pages with a valid limit, and caps limit at 200", async () => {
    const { visitId } = await workStarted(deps());

    await seedLogs(visitId, TOTAL_LOGS);

    const defaultPage = await getRecords(visitId, "?kind=log");
    const firstPage = await getRecords(visitId, `?kind=log&limit=${PAGE_LIMIT}`);
    const secondPage = await getRecords(visitId, `?kind=log&limit=${PAGE_LIMIT}&since=${firstPage.result.nextCursor}`);
    const cappedPage = await getRecords(visitId, `?kind=log&limit=${OVER_CAP_LIMIT}`);
    const { items: defaultItems, nextCursor: defaultNextCursor } = defaultPage.result;
    const { items: firstItems, nextCursor: firstNextCursor } = firstPage.result;
    const { items: secondItems } = secondPage.result;
    const { items: cappedItems, nextCursor: cappedNextCursor } = cappedPage.result;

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
    });
  });
});
