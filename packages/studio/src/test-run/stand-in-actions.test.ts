import { describe, expect, it } from "vitest";
import { answerActionsOf, standInActionsOf, waitingActionsOf } from "./stand-in-actions.js";
import type { VisitState } from "./test-visit.js";
import { humanApprovalLine, reviewLoopLine, serviceLine } from "./test-run.fixtures.js";

const approvedAction = {
  kind: "report",
  outcome: "approved",
  fields: [],
  others: [{ name: "review_feedback", kind: "value", required: false }],
};
const changesRequestedAction = {
  kind: "report",
  outcome: "changes_requested",
  fields: [{ name: "review_feedback", kind: "value", required: true }],
  others: [],
};

describe("standInActionsOf", () => {
  it("offers review a plain approved with review_feedback as an optional other output, and a changes_requested asking for required review_feedback", () => {
    expect(standInActionsOf(reviewLoopLine, "review")).toEqual([approvedAction, changesRequestedAction]);
  });

  it("offers approve the event release.answered with decision approved and with decision rejected, and an escalated with no fields and no other outputs", () => {
    expect(standInActionsOf(humanApprovalLine, "approve")).toEqual([
      { kind: "event", outcome: "approved", event: "release.answered", payload: { decision: "approved" } },
      { kind: "event", outcome: "rejected", event: "release.answered", payload: { decision: "rejected" } },
      { kind: "report", outcome: "escalated", fields: [], others: [] },
    ]);
  });

  it("carries the description of an outcome that has one and none on an outcome without", () => {
    const reviewer = reviewLoopLine.stations.get("reviewer");
    if (reviewer === undefined) throw new Error("fixture has no reviewer");
    const describedLine = {
      ...reviewLoopLine,
      stations: new Map([
        ...reviewLoopLine.stations,
        ["reviewer", { ...reviewer, outcomeDescriptions: { approved: "The draft can go out as it is." } }],
      ]),
    };

    expect(standInActionsOf(describedLine, "review")).toEqual([
      { ...approvedAction, description: "The draft can go out as it is." },
      changesRequestedAction,
    ]);
  });
});

describe("answerActionsOf", () => {
  it("offers approve a report action for each of approved, rejected and escalated, and no event action, though events answer it", () => {
    expect(answerActionsOf(humanApprovalLine, "approve")).toEqual([
      { kind: "report", outcome: "approved", fields: [], others: [] },
      { kind: "report", outcome: "rejected", fields: [], others: [] },
      { kind: "report", outcome: "escalated", fields: [], others: [] },
    ]);
  });
});

describe("waitingActionsOf", () => {
  it("offers a waiting service visit the same actions as a stand-in", () => {
    const visit: VisitState = {
      id: "0001-publish",
      nodeId: "publish",
      iteration: 1,
      station: "publisher",
      report: null,
      kind: "service",
      needs: {},
      openedAt: "2026-12-02T10:00:00.000Z",
    };

    expect(waitingActionsOf(serviceLine, [visit])).toEqual({ [visit.id]: standInActionsOf(serviceLine, "publish") });
  });
});
