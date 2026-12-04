import { describe, expect, it } from "vitest";
import { initialAnswerOf } from "./ReplayAnswerForm";
import type { ReportAction } from "./event-json";

const reviewed: ReportAction = {
  kind: "report",
  outcome: "reviewed",
  fields: [
    { name: "review_mode", kind: "value", required: true },
    { name: "test_evidence", kind: "file", required: false },
  ],
  others: [],
};

describe("initialAnswerOf", () => {
  it("splits a review_mode value and a test_evidence file into entered and picked when reviewed is among the actions", () => {
    const report = { outcome: "reviewed", produced: { review_mode: "links_only", test_evidence: "/out/evidence.txt" } };

    expect(initialAnswerOf(report, [reviewed])).toEqual({ outcome: "reviewed", entered: { review_mode: "links_only" }, picked: { test_evidence: "/out/evidence.txt" } });
  });

  it("gives empty entered and picked when the reported outcome is not among the actions", () => {
    const report = { outcome: "retired", produced: { review_mode: "links_only" } };

    expect(initialAnswerOf(report, [reviewed])).toEqual({ outcome: "retired", entered: {}, picked: {} });
  });
});
