import { describe, expect, it } from "vitest";
import { mockAnswerOf } from "./mock-answer.js";
import type { ReportAction } from "../test-run/stand-in-actions.js";

const action: ReportAction = {
  kind: "report",
  outcome: "approved",
  fields: [
    { name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] },
    { name: "notes", kind: "value", required: false },
    { name: "test_evidence", kind: "file", required: true, path: "tests/evidence.json" },
  ],
  others: [],
};

const evidenceText = '{"passed": 12}';

function replyOf(fields: Record<string, unknown>): string {
  return JSON.stringify({ produced: { review_mode: "links_only", ...fields }, files: { test_evidence: evidenceText } });
}

describe("mockAnswerOf", () => {
  it("refuses a reply that is not JSON", () => {
    expect(mockAnswerOf("sure, here you go", action)).toEqual({ refusal: expect.stringMatching(/JSON/) });
  });

  it("refuses with review_mode is required when the reply omits it", () => {
    const reply = JSON.stringify({ produced: {}, files: { test_evidence: evidenceText } });

    expect(mockAnswerOf(reply, action)).toEqual({ refusal: "review_mode is required" });
  });

  it("refuses review_mode per_file naming the allowed values", () => {
    expect(mockAnswerOf(replyOf({ review_mode: "per_file" }), action)).toEqual({
      refusal: "review_mode cannot be per_file: allowed links_only, whole_diff",
    });
  });

  it("refuses review_mode per_file before the missing test_evidence", () => {
    const reply = JSON.stringify({ produced: { review_mode: "per_file" }, files: {} });

    expect(mockAnswerOf(reply, action)).toEqual({ refusal: "review_mode cannot be per_file: allowed links_only, whole_diff" });
  });

  it("refuses a test_evidence text that is not JSON", () => {
    const reply = JSON.stringify({ produced: { review_mode: "whole_diff" }, files: { test_evidence: "all green" } });

    expect(mockAnswerOf(reply, action)).toEqual({ refusal: expect.stringMatching(/^test_evidence is not JSON: /) });
  });

  it("refuses review_mode is not text when the reply gives it the number 1", () => {
    expect(mockAnswerOf(replyOf({ review_mode: 1 }), action)).toEqual({ refusal: "review_mode is not text" });
  });

  it("refuses test_evidence is not text when the reply gives it an object", () => {
    const reply = JSON.stringify({ produced: { review_mode: "whole_diff" }, files: { test_evidence: { passed: 12 } } });

    expect(mockAnswerOf(reply, action)).toEqual({ refusal: "test_evidence is not text" });
  });

  it("reads a reply fenced in a json block", () => {
    const fenced = "```json\n" + replyOf({ notes: "looks fine" }) + "\n```";

    expect(mockAnswerOf(fenced, action)).toEqual({
      produced: { review_mode: "links_only", notes: "looks fine" },
      files: { test_evidence: evidenceText },
    });
  });

  it("drops an undeclared field extra", () => {
    expect(mockAnswerOf(replyOf({ extra: "stowaway" }), action)).toEqual({
      produced: { review_mode: "links_only" },
      files: { test_evidence: evidenceText },
    });
  });

  it("refuses with test_evidence is required when the reply omits the file", () => {
    const reply = JSON.stringify({ produced: { review_mode: "links_only" }, files: {} });

    expect(mockAnswerOf(reply, action)).toEqual({ refusal: "test_evidence is required" });
  });

  it("refuses a reply that is JSON but not an object", () => {
    expect(mockAnswerOf("[1, 2]", action)).toEqual({ refusal: "the reply is not a JSON object" });
  });

  it("reads a reply fenced in a bare block", () => {
    const fenced = "```\n" + replyOf({}) + "\n```";

    expect(mockAnswerOf(fenced, action)).toEqual({
      produced: { review_mode: "links_only" },
      files: { test_evidence: evidenceText },
    });
  });

  it("keeps notes when the reply has only produced and the action declares no file", () => {
    const valueOnly: ReportAction = { ...action, fields: [{ name: "notes", kind: "value", required: true }] };

    expect(mockAnswerOf(JSON.stringify({ produced: { notes: "fine" } }), valueOnly)).toEqual({ produced: { notes: "fine" }, files: {} });
  });

  it("keeps test_evidence when the reply has only files and the action declares no value", () => {
    const fileOnly: ReportAction = { ...action, fields: [{ name: "test_evidence", kind: "file", required: true, path: "tests/evidence.json" }] };

    expect(mockAnswerOf(JSON.stringify({ files: { test_evidence: evidenceText } }), fileOnly)).toEqual({ produced: {}, files: { test_evidence: evidenceText } });
  });
});
