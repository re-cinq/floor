import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRecordsSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { afterEach, describe, expect, it } from "vitest";
import { answerOf, errorsOf, floorHarness, knownVisits, noVisitAnswer, postWith, SERVICE_TOKEN, visitsWithSecond, visitTokenOf, WAITING_VISIT_ID } from "./test-floor.fixtures.js";
import type { FloorVisits } from "./test-floor-server.js";

const logRecord = { kind: "log", body: "x", occurredAt: "2026-12-03T10:00:00.000Z" };

const postRecords = (url: string, visitId: string, token: string, body: unknown): Promise<Response> => postWith(url, `/station-runs/${visitId}/records`, token, body);

describe("test floor POST /station-runs/:visitId/records", () => {
  const harness = floorHarness();

  afterEach(async () => {
    await harness.cleanUp();
  });

  async function startWritingFloor(): Promise<{ url: string; token: string; recordsFile: string }> {
    const runFolder = await harness.tempFolder("test-floor-run-");
    const visits: FloorVisits = {
      visitOf: (floorVisitId) => {
        const found = knownVisits.visitOf(floorVisitId);

        return found && { ...found, runFolder };
      },
    };
    const floor = await harness.start({ visits });

    return { url: floor.url, token: await visitTokenOf(floor), recordsFile: join(runFolder, "visits", "001-publish-1", "records.jsonl") };
  }

  const linesOf = async (recordsFile: string): Promise<unknown[]> =>
    (await readFile(recordsFile, "utf8").catch(() => "")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as unknown);

  it("answers 201 with the two records and appends them as lines of the visit's records.jsonl", async () => {
    const { url, token, recordsFile } = await startWritingFloor();
    const records = [
      { kind: "llm_call", body: { model: "m", inputTokens: 3 }, occurredAt: "2026-12-03T10:00:00.000Z" },
      { kind: "log", body: "hello", occurredAt: "2026-12-03T10:00:01.000Z" },
    ];

    const response = await postRecords(url, WAITING_VISIT_ID, token, { records });
    const { items: answered } = (await response.json()) as { items: unknown };
    const lines = await linesOf(recordsFile);

    expect({ status: response.status, items: answered, lines }).toEqual({
      status: 201,
      items: records,
      lines: records,
    });
  });

  it("appends two posted records as two lines in order to the visit's records.jsonl", async () => {
    const { url, token, recordsFile } = await startWritingFloor();
    const first = { ...logRecord, body: "first" };
    const second = { ...logRecord, body: "second" };

    await postRecords(url, WAITING_VISIT_ID, token, { records: [first] });
    await postRecords(url, WAITING_VISIT_ID, token, { records: [second] });

    expect(await linesOf(recordsFile)).toEqual([first, second]);
  });

  it.each([
    { fault: "no records", body: { records: [] } },
    { fault: "kind telemetry", body: { records: [{ kind: "telemetry", body: "x", occurredAt: "2026-12-03T10:00:00.000Z" }] } },
    { fault: "occurredAt yesterday", body: { records: [{ kind: "log", body: "x", occurredAt: "yesterday" }] } },
  ])("answers 400 invalid records to $fault", async ({ body }) => {
    const floor = await harness.start({ visits: knownVisits });
    const response = await postRecords(floor.url, WAITING_VISIT_ID, SERVICE_TOKEN, body);

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: "invalid records", errors: errorsOf(createRecordsSchema, body) },
    });
  });

  it("answers 403 a visit token may only touch its own visit to records posted with another visit's token", async () => {
    const otherVisitId = "223e4567-e89b-42d3-a456-426614174000";
    const floor = await harness.start({ visits: visitsWithSecond(otherVisitId) });
    const response = await postRecords(floor.url, WAITING_VISIT_ID, await visitTokenOf(floor, otherVisitId), { records: [logRecord] });

    expect(await answerOf(response)).toEqual({
      status: 403,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Forbidden", status: 403, detail: "a visit token may only touch its own visit" },
    });
  });

  it("answers 404 no visit to records for a visit nobody knows", async () => {
    const visitId = randomUUID();
    const floor = await harness.start({ visits: knownVisits });
    const response = await postRecords(floor.url, visitId, SERVICE_TOKEN, { records: [logRecord] });

    expect(await answerOf(response)).toEqual(noVisitAnswer(visitId));
  });
});
