import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  claimEventsSchema,
  createRecordsSchema,
  enqueueEventSchema,
  failEventSchema,
  readableRecordKindSchema,
  recordKindSchema,
  reportedPayloadSchema,
  startRunSchema,
} from "./wire-schemas.js";

function isAccepted(schema: z.ZodType, input: unknown) {
  return schema.safeParse(input).success;
}

const VISIT_ID = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const OCCURRED_AT = "2026-12-01T10:00:00.000Z";
const startItem = { kind: "value", ref: "main", by: "bogdan" };

describe("claimEventsSchema", () => {
  it.each([
    ["tags are missing", { limit: 1 }],
    ["tags are not strings", { tags: [1], limit: 1 }],
    ["limit is 0", { tags: ["station:shout"], limit: 0 }],
    ["limit is negative", { tags: ["station:shout"], limit: -1 }],
    ["limit is not an integer", { tags: ["station:shout"], limit: 1.5 }],
    ["limit is missing", { tags: ["station:shout"] }],
  ])("refuses a body when %s", (reason, body) => {
    expect(isAccepted(claimEventsSchema, body)).toBe(false);
  });

  it("accepts tags station:shout with limit 1", () => {
    const body = { tags: ["station:shout"], limit: 1 };

    expect(claimEventsSchema.parse(body)).toEqual(body);
  });
});

describe("failEventSchema", () => {
  it.each([
    ["error is missing", { permanent: true }],
    ["permanent is not a boolean", { error: "boom", permanent: "yes" }],
  ])("refuses a body when %s", (reason, body) => {
    expect(isAccepted(failEventSchema, body)).toBe(false);
  });

  it("accepts error boom with permanent false", () => {
    const body = { error: "boom", permanent: false };

    expect(failEventSchema.parse(body)).toEqual(body);
  });
});

describe("reportedPayloadSchema", () => {
  const report = { outcome: "success" };

  it.each([
    ["visitId is not a uuid", { visitId: "visit-1", report }],
    ["outcome is empty", { visitId: VISIT_ID, report: { outcome: "" } }],
    ["produced has a non-string value", { visitId: VISIT_ID, report: { outcome: "success", produced: { summary: 1 } } }],
    ["report is missing", { visitId: VISIT_ID }],
  ])("refuses a payload when %s", (reason, payload) => {
    expect(isAccepted(reportedPayloadSchema, payload)).toBe(false);
  });

  it("accepts a full payload and drops an unknown key", () => {
    const payload = {
      visitId: VISIT_ID,
      worker: "worker-1",
      report: { outcome: "success", produced: { summary: "done" }, sessionRef: "session-1", error: "none" },
    };

    expect(reportedPayloadSchema.parse({ ...payload, extra: true })).toEqual(payload);
  });
});

describe("recordKindSchema", () => {
  it("refuses the unknown kind trace", () => {
    expect(isAccepted(recordKindSchema, "trace")).toBe(false);
  });

  it("accepts the kind llm_call", () => {
    expect(recordKindSchema.parse("llm_call")).toBe("llm_call");
  });
});

describe("readableRecordKindSchema", () => {
  it("accepts the kind fallback, which only the sink writes", () => {
    expect(readableRecordKindSchema.parse("fallback")).toBe("fallback");
  });

  it("refuses the kind fallback for a worker to write", () => {
    expect(isAccepted(recordKindSchema, "fallback")).toBe(false);
  });
});

describe("createRecordsSchema", () => {
  it.each([
    ["records are empty", { records: [] }],
    ["a record has an unknown kind", { records: [{ kind: "trace", body: {}, occurredAt: OCCURRED_AT }] }],
  ])("refuses a body when %s", (reason, body) => {
    expect(isAccepted(createRecordsSchema, body)).toBe(false);
  });

  it("accepts a log record and coerces occurredAt to a Date", () => {
    const body = { records: [{ kind: "log", body: { line: "hi" }, occurredAt: OCCURRED_AT }] };

    expect(createRecordsSchema.parse(body)).toEqual({
      records: [{ kind: "log", body: { line: "hi" }, occurredAt: new Date(OCCURRED_AT) }],
    });
  });
});

describe("enqueueEventSchema", () => {
  it.each([
    ["name is missing", { payload: {} }],
    ["payload is missing", { name: "station.shout" }],
    ["payload is not a record", { name: "station.shout", payload: "text" }],
  ])("refuses a body when %s", (reason, body) => {
    expect(isAccepted(enqueueEventSchema, body)).toBe(false);
  });

  it("accepts a full body, coerces availableAt to a Date and drops an unknown key", () => {
    const body = { name: "station.shout", payload: { size: 1 }, dedupeKey: "k1", availableAt: OCCURRED_AT, runId: "run-1" };

    expect(enqueueEventSchema.parse({ ...body, extra: true })).toEqual({ ...body, availableAt: new Date(OCCURRED_AT) });
  });
});

describe("startRunSchema", () => {
  it.each([
    ["startItems are missing", { repo: "floor" }],
    ["repo is empty", { repo: "", startItems: {} }],
    ["an item has an unknown kind", { startItems: { doc: { ...startItem, kind: "blob" } } }],
    ["an item has no ref", { startItems: { doc: { kind: "value", by: "bogdan" } } }],
    ["an item has no by", { startItems: { doc: { kind: "value", ref: "main" } } }],
  ])("refuses a body when %s", (reason, body) => {
    expect(isAccepted(startRunSchema, body)).toBe(false);
  });

  it("accepts a body with no repo as repo null", () => {
    expect(startRunSchema.parse({ startItems: { doc: startItem } })).toEqual({ repo: null, startItems: { doc: startItem } });
  });

  it("accepts a full body", () => {
    const body = { repo: "floor", startItems: { doc: { ...startItem, sha: "abc" } }, entry: "shout", lineHash: "h1" };

    expect(startRunSchema.parse(body)).toEqual(body);
  });
});
