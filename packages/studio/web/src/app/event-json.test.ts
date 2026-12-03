import { describe, expect, it } from "vitest";
import { exampleEventOf, floorAnswerOf, type ReportAction } from "./event-json";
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

  it("fills greeting with an empty string when it is one of the action's other outputs", () => {
    const greeting: ReportField = { name: "greeting", kind: "value", required: true };
    const event = exampleEventOf("visit-1", { kind: "report", outcome: "success", fields: [], others: [greeting] });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ greeting: "" });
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

describe("floorAnswerOf", () => {
  it("returns undefined for 201", () => {
    expect(floorAnswerOf(201, "")).toBeUndefined();
  });

  it("returns undefined for 299, the top of the 2xx range", () => {
    expect(floorAnswerOf(299, "")).toBeUndefined();
  });

  it("answers with the body for 300, just past the 2xx range", () => {
    expect(floorAnswerOf(300, "moved")).toBe("The floor answered 300: moved");
  });

  it("answers with the detail of a problem+json body for 400", () => {
    const body = JSON.stringify({ type: "about:blank", title: "Bad Request", status: 400, detail: "build cannot report bogus: ..." });

    expect(floorAnswerOf(400, body)).toBe("The floor answered 400: build cannot report bogus: ...");
  });

  it("answers with the text for 400 when the body is not JSON", () => {
    expect(floorAnswerOf(400, "Invalid request payload JSON format")).toBe("The floor answered 400: Invalid request payload JSON format");
  });

  it("answers with the raw body for 400 when the detail is not a string", () => {
    expect(floorAnswerOf(400, '{"detail":5}')).toBe('The floor answered 400: {"detail":5}');
  });

  it.each(['"oops"', "null"])("answers with the raw body for 400 when the JSON body is %s", (body) => {
    expect(floorAnswerOf(400, body)).toBe(`The floor answered 400: ${body}`);
  });
});
