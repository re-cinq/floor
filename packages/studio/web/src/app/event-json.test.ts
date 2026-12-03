import { describe, expect, it } from "vitest";
import { exampleEventOf, type ReportAction } from "./event-json";
import type { ReportField } from "./stand-in-report";

const reviewMode: ReportField = { name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] };
const reviewFeedback: ReportField = { name: "review_feedback", kind: "value", required: true };
const testEvidence: ReportField = { name: "test_evidence", kind: "file", required: false };

const reportWith = (fields: ReportField[]): ReportAction => ({ kind: "report", outcome: "reviewed", fields, others: [] });

describe("exampleEventOf", () => {
  it("fills review_mode with links_only when its enum starts with links_only", () => {
    const event = exampleEventOf("visit-1", reportWith([reviewMode]));

    const { produced } = event.payload.report;

    expect(produced).toEqual({ review_mode: "links_only" });
  });

  it("fills review_feedback with an empty string when it has no enum", () => {
    const event = exampleEventOf("visit-1", reportWith([reviewFeedback]));

    const { produced } = event.payload.report;

    expect(produced).toEqual({ review_feedback: "" });
  });

  it("fills test_evidence with <blob hash> when it is a file field", () => {
    const event = exampleEventOf("visit-1", reportWith([testEvidence]));

    const { produced } = event.payload.report;

    expect(produced).toEqual({ test_evidence: "<blob hash>" });
  });

  it("leaves produced empty for an outcome with no fields", () => {
    const event = exampleEventOf("visit-1", reportWith([]));

    const { produced } = event.payload.report;

    expect(produced).toEqual({});
  });

  it("puts the visit id, worker studio and the outcome in the event", () => {
    const event = exampleEventOf("visit-1", reportWith([]));

    expect(event).toEqual({
      name: "station_run.reported",
      payload: { visitId: "visit-1", worker: "studio", report: { outcome: "reviewed", produced: {} } },
    });
  });
});
