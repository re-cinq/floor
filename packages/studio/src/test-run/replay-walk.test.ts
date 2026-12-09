import { describe, expect, it } from "vitest";
import { replayRefusalOf } from "./replay-walk.js";
import type { TestLine } from "./test-line.js";
import { reviewLoopLine, reviewVisit, writeVisit } from "./test-run.fixtures.js";

function reroutedLine(from: string, on: string, to: string): TestLine {
  const { body } = reviewLoopLine;
  const edges = body.edges.map((edge) => (edge.from === from && edge.on === on ? { ...edge, to } : edge));

  return { ...reviewLoopLine, body: { ...body, edges } };
}

describe("replayRefusalOf", () => {
  it("names 001-write-1 when the line on disk no longer sends its success to review", () => {
    const writeFinishesLine = reroutedLine("write", "success", "done");
    const visits = [writeVisit(1, 1), reviewVisit(2, 1, "approved")];

    expect(replayRefusalOf(writeFinishesLine, visits, 1)).toBe(
      "the line on disk no longer sends 001-write-1's success to review",
    );
  });

  it("names write as the start when the line on disk no longer starts at write", () => {
    const reviewFirstLine: TestLine = { ...reviewLoopLine, body: { ...reviewLoopLine.body, entry: "review" } };

    expect(replayRefusalOf(reviewFirstLine, [writeVisit(1, 1)], 0)).toBe(
      "the line on disk no longer starts at write",
    );
  });

  it("returns undefined when replaying 002-review-1 and the line still sends write's success to review", () => {
    const visits = [writeVisit(1, 1), reviewVisit(2, 1, "approved")];

    expect(replayRefusalOf(reviewLoopLine, visits, 1)).toBeUndefined();
  });

  it("returns undefined when replaying from the first visit of an unchanged line", () => {
    const visits = [writeVisit(1, 1), reviewVisit(2, 1, "approved")];

    expect(replayRefusalOf(reviewLoopLine, visits, 0)).toBeUndefined();
  });

  it("names 002-review-1's changes_requested when a later step diverges and the earlier one holds", () => {
    const changesFinishLine = reroutedLine("review", "changes_requested", "done");
    const visits = [writeVisit(1, 1), reviewVisit(2, 1, "changes_requested", "tighter"), writeVisit(3, 2)];

    expect(replayRefusalOf(changesFinishLine, visits, 2)).toBe(
      "the line on disk no longer sends 002-review-1's changes_requested to write",
    );
  });

  it("names 002-review-1's changes_requested when write was recorded at iteration 3 but the walk launches 2", () => {
    const visits = [writeVisit(1, 1), reviewVisit(2, 1, "changes_requested", "tighter"), writeVisit(3, 3)];

    expect(replayRefusalOf(reviewLoopLine, visits, 2)).toBe(
      "the line on disk no longer sends 002-review-1's changes_requested to write",
    );
  });

  it("names the start at write when the entry moved and review's changes_requested was also rerouted", () => {
    const { body } = reroutedLine("review", "changes_requested", "done");
    const movedAndRerouted: TestLine = { ...reviewLoopLine, body: { ...body, entry: "review" } };
    const visits = [writeVisit(1, 1), reviewVisit(2, 1, "changes_requested", "tighter"), writeVisit(3, 2)];

    expect(replayRefusalOf(movedAndRerouted, visits, 2)).toBe("the line on disk no longer starts at write");
  });

  it("names 002-review-1 instead of the floor's visit id when the visit carries that label", () => {
    const changesFinishLine = reroutedLine("review", "changes_requested", "done");
    const floorReview = { ...reviewVisit(2, 1, "changes_requested", "tighter"), id: "3e5f9a10-0000-4000-8000-000000000002", label: "002-review-1" };
    const visits = [writeVisit(1, 1), floorReview, writeVisit(3, 2)];

    expect(replayRefusalOf(changesFinishLine, visits, 2)).toBe(
      "the line on disk no longer sends 002-review-1's changes_requested to write",
    );
  });

  it("names 001-write-1 as never reported when its visit has no report and the run goes on from 002-review-1", () => {
    const visits = [{ ...writeVisit(1, 1), report: null }, reviewVisit(2, 1, "approved")];

    expect(replayRefusalOf(reviewLoopLine, visits, 1)).toBe(
      "001-write-1 never reported, so the run cannot go on from 002-review-1",
    );
  });
});
