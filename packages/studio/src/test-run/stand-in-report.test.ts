import { Refusal } from "@re-cinq/floor-assembly-lines";
import { describe, expect, it } from "vitest";
import { standInReport } from "./stand-in-report.js";
import type { TestLine } from "./test-line.js";
import { reviewLoopLine } from "./test-run.fixtures.js";

const reviewModeLine: TestLine = {
  id: "review-mode",
  body: {
    entry: "review",
    exit: "done",
    fail: "abandoned",
    args: {},
    nodes: [{ id: "review", station: "reviewer" }, { id: "done" }, { id: "abandoned" }],
    edges: [
      { from: "review", to: "done", on: "links_only" },
      { from: "review", to: "done", on: "whole_diff" },
    ],
  },
  stations: new Map([
    [
      "reviewer",
      {
        kind: "human",
        outcomes: ["links_only", "whole_diff"],
        needs: [],
        produces: [{ name: "review_mode", kind: "value", enum: ["links_only", "whole_diff"] }],
      },
    ],
  ]),
};

describe("standInReport", () => {
  it("refuses review reporting rejected, which reviewer does not have among approved and changes_requested", () => {
    expect(() => standInReport(reviewLoopLine, "review", { outcome: "rejected", produced: {} })).toThrow(
      new Refusal("review cannot report rejected: its station reviewer has the outcomes approved, changes_requested"),
    );
  });

  it("reports failed for review, though reviewer lists only approved and changes_requested", async () => {
    const answered = Promise.resolve().then(() => standInReport(reviewLoopLine, "review", { outcome: "failed", produced: {} }));

    await expect(answered).resolves.toEqual({ outcome: "failed" });
  });

  it.each<Record<string, string>>([{}, { review_feedback: "" }, { review_feedback: "   " }])(
    "refuses review requesting changes when the reason is given as %j",
    (produced) => {
      expect(() => standInReport(reviewLoopLine, "review", { outcome: "changes_requested", produced })).toThrow(
        new Refusal("review_feedback is required when review reports changes_requested"),
      );
    },
  );

  it("refuses review_mode full, which reviewer does not have among links_only and whole_diff", () => {
    expect(() =>
      standInReport(reviewModeLine, "review", { outcome: "links_only", produced: { review_mode: "full" } }),
    ).toThrow(new Refusal("review_mode cannot be full: station reviewer allows links_only, whole_diff"));
  });

  it.each([
    { entered: "links_only", report: { outcome: "links_only", produced: { review_mode: "links_only" } } },
    { entered: "", report: { outcome: "links_only" } },
  ])("reports $report.outcome for review_mode '$entered', entered or left blank", ({ entered, report }) => {
    expect(standInReport(reviewModeLine, "review", { outcome: "links_only", produced: { review_mode: entered } })).toEqual(report);
  });

  it("reports changes_requested with review_feedback 'Tighten the intro: it buries the finding.' and drops secret, which reviewer does not declare", () => {
    expect(
      standInReport(reviewLoopLine, "review", {
        outcome: "changes_requested",
        produced: { review_feedback: "Tighten the intro: it buries the finding.", secret: "injected" },
      }),
    ).toEqual({
      outcome: "changes_requested",
      produced: { review_feedback: "Tighten the intro: it buries the finding." },
    });
  });
});
