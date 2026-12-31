import { describe, expect, it } from "vitest";
import { answerOfEventText, enteredOfEvent, exampleActionOf, exampleEventOf, floorAnswerOf, type ReportAction } from "./event-json";
import type { ReportField, StandInAction } from "./stand-in-report";

const reviewMode: ReportField = { name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] };
const reviewFeedback: ReportField = { name: "review_feedback", kind: "value", required: true };
const testEvidence: ReportField = { name: "test_evidence", kind: "file", required: true };

const reportWith = (fields: ReportField[]): ReportAction => ({ kind: "report", outcome: "reviewed", fields, others: [] });

describe("exampleActionOf", () => {
  const failedEvent: StandInAction = { kind: "event", outcome: "failed", event: "build.failed", payload: {} };

  it("answers the later reviewed report action when a build.failed event action is chosen", () => {
    const reviewed = reportWith([]);

    expect(exampleActionOf(failedEvent, [failedEvent, reviewed])).toBe(reviewed);
  });

  it("answers the chosen report action itself when another report action is listed first", () => {
    const reviewed = reportWith([]);
    const approved: ReportAction = { ...reviewed, outcome: "approved" };

    expect(exampleActionOf(approved, [reviewed, approved])).toBe(approved);
  });
});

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

  it("fills test_evidence with <blob hash of test_evidence> when it is a file field", () => {
    const event = exampleEventOf("visit-1", reportWith([testEvidence]));

    const { produced } = event.payload.report;

    expect(produced).toEqual({ test_evidence: "<blob hash of test_evidence>" });
  });

  it("fills test_evidence with its known hash sha256-ab12", () => {
    const event = exampleEventOf("visit-1", reportWith([testEvidence]), {}, { test_evidence: "sha256-ab12" });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ test_evidence: "sha256-ab12" });
  });

  it("fills greeting with an empty string when it is one of the action's other outputs", () => {
    const greeting: ReportField = { name: "greeting", kind: "value", required: true };
    const event = exampleEventOf("visit-1", { kind: "report", outcome: "success", fields: [], others: [greeting] });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ greeting: "" });
  });

  it("fills review_feedback with the entered done and keeps the placeholder links_only for review_mode", () => {
    const event = exampleEventOf("visit-1", reportWith([reviewMode, reviewFeedback]), { review_feedback: "done" });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ review_mode: "links_only", review_feedback: "done" });
  });

  it("keeps <blob hash of test_evidence> for test_evidence when pasted text is entered for the file field", () => {
    const event = exampleEventOf("visit-1", reportWith([testEvidence]), { test_evidence: "# Pasted report" });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ test_evidence: "<blob hash of test_evidence>" });
  });

  it("leaves the optional other output audit_note out of produced when nothing is entered for it", () => {
    const auditNote: ReportField = { name: "audit_note", kind: "value", required: false };
    const event = exampleEventOf("visit-1", { kind: "report", outcome: "success", fields: [], others: [auditNote] });

    const { produced } = event.payload.report;

    expect(produced).toEqual({});
  });

  it("keeps the placeholder for the required summary when nothing is entered for it", () => {
    const summary: ReportField = { name: "summary", kind: "value", required: true };
    const event = exampleEventOf("visit-1", { kind: "report", outcome: "success", fields: [summary], others: [] });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ summary: "" });
  });

  it("shows the entered text for the optional value field audit_note", () => {
    const auditNote: ReportField = { name: "audit_note", kind: "value", required: false };
    const event = exampleEventOf("visit-1", { kind: "report", outcome: "success", fields: [auditNote], others: [] }, { audit_note: "checked" });

    const { produced } = event.payload.report;

    expect(produced).toEqual({ audit_note: "checked" });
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

  it("leaves the optional other file notes out of produced without a hash and shows it with the hash sha256-cd34", () => {
    const notes: ReportField = { name: "notes", kind: "file", required: false };
    const action: ReportAction = { kind: "report", outcome: "shipped", fields: [], others: [notes] };

    const producedOf = (hashes: Record<string, string>) => exampleEventOf("visit-1", action, {}, hashes).payload;
    const reportedOf = (hashes: Record<string, string>) => producedOf(hashes).report.produced;

    expect({ without: reportedOf({}), withHash: reportedOf({ notes: "sha256-cd34" }) }).toEqual({ without: {}, withHash: { notes: "sha256-cd34" } });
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

describe("answerOfEventText", () => {
  const summary: ReportField = { name: "summary", kind: "value", required: true };
  const verdict: ReportField = { name: "verdict", kind: "value", required: false, enum: ["approved", "rejected"] };
  const success: StandInAction = { kind: "report", outcome: "success", fields: [summary], others: [verdict] };
  const failed: StandInAction = { kind: "event", outcome: "failed", event: "build.failed", payload: {} };
  const check = { nodeId: "build", stationId: "builder", actions: [success, failed] };
  const reportedText = (outcome: string, produced: Record<string, string>) =>
    JSON.stringify({ name: "station_run.reported", payload: { visitId: "visit-1", worker: "studio", report: { outcome, produced } } });

  it("answers success with summary done for a valid station_run.reported event", () => {
    expect(answerOfEventText(reportedText("success", { summary: "done" }), check)).toEqual({ outcome: "success", produced: { summary: "done" } });
  });

  it("refuses shipped, listing the station's outcomes success and failed", () => {
    expect(answerOfEventText(reportedText("shipped", {}), check)).toEqual({
      refusal: "build cannot report shipped: its station builder has the outcomes success, failed",
    });
  });

  it("answers failed for station builder, though its actions list only success", () => {
    expect(answerOfEventText(reportedText("failed", {}), { ...check, actions: [success] })).toEqual({ outcome: "failed", produced: {} });
  });

  it("refuses success with colour red, which is not an output of station builder", () => {
    expect(answerOfEventText(reportedText("success", { summary: "done", colour: "red" }), check)).toEqual({
      refusal: "colour is not an output of station builder",
    });
  });

  it("refuses success with verdict maybe, outside the enum approved, rejected", () => {
    expect(answerOfEventText(reportedText("success", { summary: "done", verdict: "maybe" }), check)).toEqual({
      refusal: "verdict cannot be maybe: station builder allows approved, rejected",
    });
  });

  it("refuses the text {\"name\":  with Not JSON and the parse message", () => {
    expect(answerOfEventText('{"name": ', check)).toEqual({ refusal: "Not JSON: Unexpected end of JSON input" });
  });

  it("refuses the JSON {\"name\":\"build.done\"} as not a station_run.reported event", () => {
    expect(answerOfEventText('{"name":"build.done"}', check)).toEqual({
      refusal: "Not a station_run.reported event with payload.report.outcome",
    });
  });

  it("refuses the name build.done around a valid report as not a station_run.reported event", () => {
    const text = '{"name":"build.done","payload":{"report":{"outcome":"success","produced":{}}}}';

    expect(answerOfEventText(text, check)).toEqual({ refusal: "Not a station_run.reported event with payload.report.outcome" });
  });

  it("refuses success with summary 5, a number, as not a station_run.reported event", () => {
    const text = '{"name":"station_run.reported","payload":{"report":{"outcome":"success","produced":{"summary":5}}}}';

    expect(answerOfEventText(text, check)).toEqual({ refusal: "Not a station_run.reported event with payload.report.outcome" });
  });
});

describe("enteredOfEvent", () => {
  it("drops the deleted value and keeps the pasted file text when produced holds only a file hash", () => {
    const summary: ReportField = { name: "summary", kind: "value", required: true };
    const report: ReportField = { name: "report", kind: "file", required: false };

    const entered = enteredOfEvent({ summary: "old", report: "# pasted" }, { report: "9f86d081884c7d65" }, [summary, report]);

    expect(entered).toEqual({ report: "# pasted" });
  });

  it("replaces the entered summary old with the produced new", () => {
    const summary: ReportField = { name: "summary", kind: "value", required: true };

    expect(enteredOfEvent({ summary: "old" }, { summary: "new" }, [summary])).toEqual({ summary: "new" });
  });

  it("sets the produced summary new although nothing was entered for it", () => {
    const summary: ReportField = { name: "summary", kind: "value", required: true };

    expect(enteredOfEvent({}, { summary: "new" }, [summary])).toEqual({ summary: "new" });
  });
});
