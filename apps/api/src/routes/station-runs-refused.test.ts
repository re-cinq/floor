import { describe, expect, it } from "vitest";
import { mintVisitToken } from "../visit-token.js";
import { authHeaders, injectJson, setupTestServer, VISIT_TOKEN_SECRET } from "../test-server.js";
import { tickDispatcherUntilIdle, workStarted } from "../test-fixtures.js";

const { server, deps } = setupTestServer();

const OCCURRED_AT = "2026-01-01T00:00:00Z";
const OVERSIZED = { text: "x".repeat(64 * 1024 + 1) };
const UNKNOWN_KIND = { kind: "shout", body: {}, occurredAt: OCCURRED_AT };
const UNREADABLE_DATE = { kind: "log", body: {}, occurredAt: "yesterday-ish" };
const OVERSIZED_LOG = { kind: "log", body: OVERSIZED, occurredAt: OCCURRED_AT };

describe("POST /station-runs/{id}/records, with some records refused", () => {
  it.each([
    { refusal: "a log of an unknown kind", record: UNKNOWN_KIND },
    { refusal: "a log with an unreadable date", record: UNREADABLE_DATE },
    { refusal: "a log over 64 KiB", record: OVERSIZED_LOG },
    { refusal: "a null in the list", record: null },
    { refusal: "a log with no body", record: { kind: "log", occurredAt: OCCURRED_AT } },
    { refusal: "an llm_call with an unreadable date", record: { ...priced(9), occurredAt: "yesterday-ish" } },
    { refusal: "an llm_call over 64 KiB", record: { kind: "llm_call", body: OVERSIZED, occurredAt: OCCURRED_AT } },
  ])("writes the llm_call of 1.5 USD sent beside $refusal", async ({ record }) => {
    const { visitId } = await workStarted(deps());

    await post(visitId, { records: [record, priced(1.5)] });

    expect(await writtenCalls(visitId)).toEqual([{ costUsd: 1.5 }]);
  });

  it("writes the llm_calls of $1 then $2 in their order around a log of an unknown kind", async () => {
    const { visitId } = await workStarted(deps());

    await post(visitId, { records: [priced(1), UNKNOWN_KIND, priced(2)] });

    expect(await writtenCalls(visitId)).toEqual([{ costUsd: 1 }, { costUsd: 2 }]);
  });

  it.each([
    { refusal: "an unknown kind", record: UNKNOWN_KIND },
    { refusal: "a body over 64 KiB", record: OVERSIZED_LOG },
  ])("answers 400 saying 1 llm_call record was written beside $refusal", async ({ record }) => {
    const { visitId } = await workStarted(deps());

    const { statusCode, result } = await post(visitId, { records: [priced(1.5), record] });

    expect({ statusCode, ...result }).toMatchObject({ statusCode: 400, detail: expect.stringMatching(/\b1 llm_call record/) });
  });

  it.each([
    { refusal: "an unknown kind", record: UNKNOWN_KIND },
    { refusal: "an unreadable date", record: UNREADABLE_DATE },
    { refusal: "a body over 64 KiB", record: OVERSIZED_LOG },
  ])("names records.1 in its errors when the second record has $refusal", async ({ record }) => {
    const { visitId } = await workStarted(deps());

    const { result } = await post(visitId, { records: [priced(1.5), record] });

    expect(result.errors).toEqual([expect.stringMatching(/^records\.1\b/)]);
  });

  it("names records.0 and records.2 when the first is over 64 KiB and the third has an unknown kind", async () => {
    const { visitId } = await workStarted(deps());

    const { result } = await post(visitId, { records: [OVERSIZED_LOG, priced(1.5), UNKNOWN_KIND] });

    expect([...(result.errors ?? [])].sort()).toEqual([expect.stringMatching(/^records\.0\b/), expect.stringMatching(/^records\.2\b/)]);
  });

  it("writes no log of a batch of a sound log and a record of an unknown kind", async () => {
    const { visitId } = await workStarted(deps());

    await post(visitId, { records: [{ kind: "log", body: { line: "kept?" }, occurredAt: OCCURRED_AT }, UNKNOWN_KIND, priced(1.5)] });

    expect((await deps().records.list(visitId, "log", { limit: 10 })).items).toEqual([]);
  });

  it.each([
    { body: "an object with no records", payload: { kind: "llm_call", body: { costUsd: 1.5 }, occurredAt: OCCURRED_AT } },
    { body: "a records that is one llm_call, not a list", payload: { records: priced(1.5) } },
    { body: "a bare list of records", payload: [priced(1.5)] },
    { body: "an empty list of records", payload: { records: [] } },
  ])("answers 400 to $body and writes nothing", async ({ payload }) => {
    const { visitId } = await workStarted(deps());

    const { statusCode } = await post(visitId, payload);

    expect({ statusCode, written: await writtenCalls(visitId) }).toEqual({ statusCode: 400, written: [] });
  });

  it("writes nothing of a partly malformed batch sent with another visit's token", async () => {
    const { visitId } = await workStarted(deps());
    const token = mintVisitToken("00000000-0000-4000-8000-00000000000b", new Date("2026-01-01T01:00:00Z"), VISIT_TOKEN_SECRET);

    await post(visitId, { records: [priced(1.5), UNKNOWN_KIND] }, { authorization: `Bearer ${token}` });

    expect(await writtenCalls(visitId)).toEqual([]);
  });
});

describe("POST /station-runs/{id}/records, after the visit reported", () => {
  it("answers 201 to a $2 llm_call, adds it to the run's cost of $1 and leaves the outcome as reported", async () => {
    const { visitId, runId } = await workStarted(deps());
    await post(visitId, { records: [priced(1)] });
    await deps().runs.report(visitId, { outcome: "success" });
    await tickDispatcherUntilIdle(deps());

    const { statusCode } = await post(visitId, { records: [priced(2)] });
    const costs = await injectJson<{ items: { costUsd: number }[] }>(server(), { method: "GET", url: `/costs?run=${runId}&group=run`, headers: authHeaders() });
    const [spent] = costs.result.items;
    const visit = await deps().runs.visit(visitId);
    const run = await deps().runs.get(runId);

    expect({ statusCode, costUsd: spent.costUsd, visit: visit?.report?.outcome, run: run?.outcome }).toEqual({ statusCode: 201, costUsd: 3, visit: "success", run: "success" });
  });
});

function priced(costUsd: number) {
  return { kind: "llm_call", body: { costUsd }, occurredAt: OCCURRED_AT };
}

function post(visitId: string, payload: object, headers: Record<string, string> = authHeaders()) {
  return injectJson<{ detail?: string; errors?: string[] }>(server(), { method: "POST", url: `/station-runs/${visitId}/records`, headers, payload });
}

async function writtenCalls(visitId: string): Promise<unknown[]> {
  const page = await deps().records.list(visitId, "llm_call", { limit: 10 });

  return page.items.map((record) => record.body);
}
