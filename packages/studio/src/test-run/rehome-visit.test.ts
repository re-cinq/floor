import { describe, expect, it } from "vitest";
import { rehomedVisitOf } from "./rehome-visit.js";
import type { VisitState } from "./test-visit.js";

const visitWith = (needs: Record<string, string>, report: VisitState["report"]): VisitState => ({
  id: "001-write-1",
  nodeId: "write",
  iteration: 1,
  station: null,
  kind: "agent",
  needs,
  report,
  openedAt: "2026-12-03T10:00:00.000Z",
});

describe("rehomedVisitOf", () => {
  it("moves a need ref inside /w/run-1 to /w/run-2", () => {
    const visit = visitWith({ brief: "/w/run-1/visits/a/brief.md" }, null);

    expect(rehomedVisitOf(visit, "/w/run-1", "/w/run-2").needs).toEqual({ brief: "/w/run-2/visits/a/brief.md" });
  });

  it("moves a produced ref inside /w/run-1 to /w/run-2", () => {
    const visit = visitWith({}, { outcome: "success", produced: { draft: "/w/run-1/visits/a/outputs/draft.md" } });

    expect(rehomedVisitOf(visit, "/w/run-1", "/w/run-2").report).toEqual({ outcome: "success", produced: { draft: "/w/run-2/visits/a/outputs/draft.md" } });
  });

  it("keeps a ref outside /w/run-1", () => {
    const visit = visitWith({ brief: "/elsewhere/brief.md" }, null);

    expect(rehomedVisitOf(visit, "/w/run-1", "/w/run-2").needs).toEqual({ brief: "/elsewhere/brief.md" });
  });

  it("keeps a ref in /w/run-1-2, a sibling whose name only starts with /w/run-1", () => {
    const visit = visitWith({ brief: "/w/run-1-2/x" }, null);

    expect(rehomedVisitOf(visit, "/w/run-1", "/w/run-2").needs).toEqual({ brief: "/w/run-1-2/x" });
  });

  it("keeps report null when the visit has no report", () => {
    expect(rehomedVisitOf(visitWith({}, null), "/w/run-1", "/w/run-2").report).toBeNull();
  });
});
