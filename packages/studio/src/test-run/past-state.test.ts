import { describe, expect, it } from "vitest";
import { pastStateOf } from "./past-state.js";
import type { RunSummary } from "./run-summary.js";

const noTally = { visits: 0, durationMs: 0, costUsd: 0, costUnstated: 0 };

describe("pastStateOf", () => {
  it("carries replayOf run review-loop-20261203-140211 and visit 002-review-1 from the summary", () => {
    const replayOf = { run: "/w/review-loop-20261203-140211", visit: "002-review-1" };
    const summary: RunSummary = {
      line: "review-loop",
      startedAt: "2026-12-03T14:02:11.000Z",
      startItems: {},
      status: "settled",
      replayOf,
      totals: { run: noTally, nodes: [] },
    };

    const state = pastStateOf("/w/review-loop-20261203-150000", summary, [], { records: {}, needs: {} });

    expect(state.replayOf).toEqual(replayOf);
  });
});
