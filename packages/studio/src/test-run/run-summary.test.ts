import { describe, expect, it } from "vitest";
import { runSummaryOf } from "./run-summary.js";

describe("runSummaryOf", () => {
  it("leaves permission out of the summary for a run recorded before permissions", () => {
    const summary = runSummaryOf("2026-12-04T10:00:00Z", {}, { lineId: "write", status: "settled", visits: [] });

    expect(Object.keys(summary)).not.toContain("permission");
  });
});
