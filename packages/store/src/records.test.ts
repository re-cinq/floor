import { expect, it } from "vitest";
import { MAX_RECORD_BODY_BYTES } from "./record-caps.js";
import type { RecordInput, RecordKind, RecordTrail } from "./records.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const VISIT_A = "00000000-0000-4000-8000-00000000000a";
const VISIT_B = "00000000-0000-4000-8000-00000000000b";
const FIXED_AT = new Date("2026-01-01T00:00:00Z");
const BODY_WITH_DATE = { line: "hello", when: new Date("2026-12-04T10:00:00Z"), dropped: undefined };
const BODY_AS_JSON = { line: "hello", when: "2026-12-04T10:00:00.000Z" };

function priced(costUsd: number): RecordInput {
  return { kind: "llm_call", body: { costUsd }, occurredAt: FIXED_AT };
}

function sized(kind: RecordKind): RecordInput {
  return { kind, body: { text: "x".repeat(MAX_RECORD_BODY_BYTES + 1) }, occurredAt: FIXED_AT };
}

async function refused(records: RecordTrail, batch: RecordInput[]): Promise<void> {
  await records.append(VISIT_A, batch).catch(() => {});
}

async function writtenCalls(records: RecordTrail, visitId: string): Promise<{ seq: number; body: unknown }[]> {
  const page = await records.list(visitId, "llm_call", { limit: 10 });

  return page.items.map(({ seq, body }) => ({ seq, body }));
}

async function expectNoLogs(records: RecordTrail, visitId: string): Promise<void> {
  const page = await records.list(visitId, "log", { limit: 10 });

  expect(page.items).toHaveLength(0);
}

describeOnEachStore("RecordsStore.append", ({ records }) => {
  it("starts seq at 1", async () => {
    const [record] = await records().append(VISIT_A, [{ kind: "log", body: { line: "hello" }, occurredAt: FIXED_AT }]);

    expect(record!.seq).toBe(1);
  });

  it("keeps seq per kind, not shared across kinds", async () => {
    const appended = await records().append(VISIT_A, [
      { kind: "log", body: { line: "one" }, occurredAt: FIXED_AT },
      { kind: "turn", body: { role: "user" }, occurredAt: FIXED_AT },
      { kind: "log", body: { line: "two" }, occurredAt: FIXED_AT },
    ]);

    const seqByKind = appended.map((record) => `${record.kind}:${record.seq}`).sort();

    expect(seqByKind).toEqual(["log:1", "log:2", "turn:1"]);
  });

  it("keeps seq per visit, not shared across visits", async () => {
    await records().append(VISIT_A, [{ kind: "log", body: {}, occurredAt: FIXED_AT }]);

    const [record] = await records().append(VISIT_B, [{ kind: "log", body: {}, occurredAt: FIXED_AT }]);

    expect(record!.seq).toBe(1);
  });

  it("continues from the highest seq already written", async () => {
    await records().append(VISIT_A, [{ kind: "log", body: {}, occurredAt: FIXED_AT }]);

    const [record] = await records().append(VISIT_A, [{ kind: "log", body: {}, occurredAt: FIXED_AT }]);

    expect(record!.seq).toBe(2);
  });

  it("never collides on seq under concurrent appends to the same visit and kind", async () => {
    const [first, second] = await Promise.all([
      records().append(VISIT_A, [{ kind: "log", body: { attempt: 1 }, occurredAt: FIXED_AT }]),
      records().append(VISIT_A, [{ kind: "log", body: { attempt: 2 }, occurredAt: FIXED_AT }]),
    ]);

    expect(new Set([first[0]!.seq, second[0]!.seq]).size).toBe(2);
  });

  it("returns the body as JSON: dates as ISO strings, undefined fields left out", async () => {
    const [record] = await records().append(VISIT_A, [{ kind: "log", body: BODY_WITH_DATE, occurredAt: FIXED_AT }]);

    expect(record!.body).toStrictEqual(BODY_AS_JSON);
  });

  it("refuses a body over the 64 KB cap", async () => {
    const oversized = { text: "x".repeat(MAX_RECORD_BODY_BYTES + 1) };

    await expect(records().append(VISIT_A, [{ kind: "log", body: oversized, occurredAt: FIXED_AT }])).rejects.toThrow(/exceeds the/);
  });

  it("writes the llm_call costing $1.5 of a batch refused for an oversized log", async () => {
    await refused(records(), [sized("log"), priced(1.5)]);

    expect(await writtenCalls(records(), VISIT_A)).toEqual([{ seq: 1, body: { costUsd: 1.5 } }]);
  });

  it("writes the llm_calls of $1 then $2 in their order around an oversized llm_call", async () => {
    await refused(records(), [priced(1), sized("llm_call"), priced(2)]);

    expect(await writtenCalls(records(), VISIT_A)).toEqual([{ seq: 1, body: { costUsd: 1 } }, { seq: 2, body: { costUsd: 2 } }]);
  });

  it("leaves out the sound log of a batch refused for an oversized one, llm_call or not", async () => {
    await refused(records(), [{ kind: "log", body: { line: "kept?" }, occurredAt: FIXED_AT }, sized("log"), priced(1.5)]);

    await expectNoLogs(records(), VISIT_A);
  });

  it("writes no record of an oversized llm_call sent alone", async () => {
    await refused(records(), [sized("llm_call")]);

    expect(await writtenCalls(records(), VISIT_A)).toEqual([]);
  });

  it("still rejects a batch of a $1.5 llm_call and an oversized log", async () => {
    await expect(records().append(VISIT_A, [priced(1.5), sized("log")])).rejects.toThrow(/exceeds the/);
  });
}, { needs: ["records"] });

describeOnEachStore("RecordsStore.list", ({ records }) => {
  async function fiveLogsFor(visitId: string): Promise<void> {
    for (let index = 1; index <= 5; index++) {
      await records().append(visitId, [{ kind: "log", body: { index }, occurredAt: FIXED_AT }]);
    }
  }

  it("orders by seq", async () => {
    await fiveLogsFor(VISIT_A);

    const page = await records().list(VISIT_A, "log", { limit: 10 });

    expect(page.items.map((record) => record.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("pages forward with after and a full page's nextCursor", async () => {
    await fiveLogsFor(VISIT_A);

    const firstPage = await records().list(VISIT_A, "log", { limit: 2 });
    const secondPage = await records().list(VISIT_A, "log", { after: firstPage.nextCursor!, limit: 2 });

    expect({ first: firstPage.items.map((record) => record.seq), second: secondPage.items.map((record) => record.seq) }).toEqual({
      first: [1, 2],
      second: [3, 4],
    });
  });

  it("gives a full page a nextCursor equal to its last seq", async () => {
    await fiveLogsFor(VISIT_A);

    const page = await records().list(VISIT_A, "log", { limit: 2 });

    expect(page.nextCursor).toBe(2);
  });

  it("gives a page short of the limit a null nextCursor", async () => {
    await fiveLogsFor(VISIT_A);

    const page = await records().list(VISIT_A, "log", { after: 3, limit: 10 });

    expect(page.nextCursor).toBeNull();
  });

  it("never returns another kind's records", async () => {
    await records().append(VISIT_A, [{ kind: "turn", body: {}, occurredAt: FIXED_AT }]);

    await expectNoLogs(records(), VISIT_A);
  });

  it("never returns another visit's records", async () => {
    await records().append(VISIT_B, [{ kind: "log", body: {}, occurredAt: FIXED_AT }]);

    await expectNoLogs(records(), VISIT_A);
  });
}, { needs: ["records"] });

describeOnEachStore("RecordsStore.latest", ({ records }) => {
  it("returns the newest record of the kind", async () => {
    await records().append(VISIT_A, [
      { kind: "log", body: { line: "one" }, occurredAt: FIXED_AT },
      { kind: "log", body: { line: "two" }, occurredAt: FIXED_AT },
    ]);

    const latest = await records().latest(VISIT_A, "log");

    expect(latest).toMatchObject({ seq: 2, body: { line: "two" } });
  });

  it("returns the body as JSON: dates as ISO strings, undefined fields left out", async () => {
    await records().append(VISIT_A, [{ kind: "log", body: BODY_WITH_DATE, occurredAt: FIXED_AT }]);

    const latest = await records().latest(VISIT_A, "log");

    expect(latest?.body).toStrictEqual(BODY_AS_JSON);
  });

  it("returns null for a kind the visit has none of", async () => {
    expect(await records().latest(VISIT_A, "session")).toBeNull();
  });
}, { needs: ["records"] });

describeOnEachStore("RecordsStore.latestForVisits", ({ records }) => {
  it("leaves out a visit with no record of the kind", async () => {
    await records().append(VISIT_A, [{ kind: "log", body: { line: "hello" }, occurredAt: FIXED_AT }]);
    await records().append(VISIT_B, [{ kind: "llm_call", body: { costUsd: 1 }, occurredAt: FIXED_AT }]);

    const latestByVisit = await records().latestForVisits([VISIT_A, VISIT_B], "llm_call");

    expect([...latestByVisit.keys()]).toEqual([VISIT_B]);
  });

  it("gives the record with the higher seq for a visit with two llm_calls", async () => {
    await records().append(VISIT_A, [
      { kind: "llm_call", body: { costUsd: 1 }, occurredAt: FIXED_AT },
      { kind: "llm_call", body: { costUsd: 2 }, occurredAt: FIXED_AT },
    ]);

    const latestByVisit = await records().latestForVisits([VISIT_A], "llm_call");

    expect(latestByVisit.get(VISIT_A)).toMatchObject({ seq: 2, body: { costUsd: 2 } });
  });
}, { needs: ["records"] });

describeOnEachStore("RecordsStore.pricedCallExists", ({ records }) => {
  it("answers false for a visit with no llm_call record", async () => {
    await records().append(VISIT_A, [{ kind: "log", body: { line: "hello" }, occurredAt: FIXED_AT }]);

    expect(await records().pricedCallExists(VISIT_A)).toEqual(false);
  });

  it.each([
    { situation: "no costUsd", body: { usage: { input_tokens: 1 } } },
    { situation: "a null costUsd", body: { costUsd: null, usage: { input_tokens: 1 } } },
  ])("answers false for an llm_call with $situation", async ({ body }) => {
    await records().append(VISIT_A, [{ kind: "llm_call", body, occurredAt: FIXED_AT }]);

    expect(await records().pricedCallExists(VISIT_A)).toEqual(false);
  });

  it("answers true for an llm_call with costUsd 0", async () => {
    await records().append(VISIT_A, [{ kind: "llm_call", body: { costUsd: 0 }, occurredAt: FIXED_AT }]);

    expect(await records().pricedCallExists(VISIT_A)).toEqual(true);
  });

  it("answers false for visit a when only visit b has a priced llm_call", async () => {
    await records().append(VISIT_B, [{ kind: "llm_call", body: { costUsd: 1 }, occurredAt: FIXED_AT }]);

    expect(await records().pricedCallExists(VISIT_A)).toEqual(false);
  });
}, { needs: ["records"] });

