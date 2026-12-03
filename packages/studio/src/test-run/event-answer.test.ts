import { describe, expect, it } from "vitest";
import { answeredVisitsOf, eventOutcomeOf } from "./event-answer.js";
import type { VisitState } from "./test-visit.js";
import { humanApprovalLine, reportingServiceLine } from "./test-run.fixtures.js";

describe("eventOutcomeOf", () => {
  it.each([
    { why: "the decision is neither approved nor rejected", nodeId: "approve", name: "release.answered", payload: { decision: "maybe" } },
    { why: "the payload carries no decision", nodeId: "approve", name: "release.answered", payload: {} },
    { why: "approve waits on release.answered, not release.requested", nodeId: "approve", name: "release.requested", payload: { decision: "approved" } },
    { why: "the event answers approve, and done is the node asked about", nodeId: "done", name: "release.answered", payload: { decision: "approved" } },
  ])("gives $nodeId no outcome from $name when $why", ({ nodeId, name, payload }) => {
    expect(eventOutcomeOf(humanApprovalLine, nodeId, { name, payload })).toBeUndefined();
  });

  it.each([
    { decision: "approved", outcome: "approved" },
    { decision: "rejected", outcome: "rejected" },
  ])("gives approve the outcome $outcome from release.answered with decision $decision", ({ decision, outcome }) => {
    expect(eventOutcomeOf(humanApprovalLine, "approve", { name: "release.answered", payload: { decision } })).toBe(outcome);
  });
});

describe("answeredVisitsOf", () => {
  it("answers a waiting service visit with success from an event its node reports match", () => {
    const waitingService: VisitState = {
      id: "001-publish-1",
      nodeId: "publish",
      iteration: 1,
      station: "publisher",
      report: null,
      kind: "service",
      needs: {},
      openedAt: "2026-12-02T10:00:00.000Z",
    };

    expect(answeredVisitsOf(reportingServiceLine, [waitingService], { name: "release.published", payload: { status: "ok" } })).toEqual([
      { visit: waitingService, outcome: "success" },
    ]);
  });
});
