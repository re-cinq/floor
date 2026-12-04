import { Refusal } from "@re-cinq/floor-assembly-lines";
import { describe, expect, it } from "vitest";
import { reopened, settled, type SettleInput } from "./run-settling.js";

describe("settled", () => {
  it("refuses settling a run already cancelled", () => {
    const cancelled = { outcome: "cancelled", reason: "first", finishedAt: new Date("2026-01-01T00:00:00Z") };
    const settle: SettleInput = { runId: "r1", outcome: "error", reason: "second", now: new Date("2026-01-02T00:00:00Z") };

    expect(() => settled(cancelled, settle)).toThrow(new Refusal('run "r1" is already finished'));
  });

  it("settles an open run as success at the given time", () => {
    const open = { outcome: null, reason: null, finishedAt: null };
    const now = new Date("2026-01-02T00:00:00Z");
    const settle: SettleInput = { runId: "r1", outcome: "success", reason: null, now };

    expect(settled(open, settle)).toEqual({ outcome: "success", reason: null, finishedAt: now });
  });
});

describe("reopened", () => {
  it("gives nothing to reopen for a run still open", () => {
    const open = { outcome: null, reason: null, finishedAt: null };

    expect(reopened(open)).toBeNull();
  });

  it("clears the outcome, reason and finish time of a cancelled run", () => {
    const cancelled = { outcome: "cancelled", reason: "stopped by ana", finishedAt: new Date("2026-01-01T00:00:00Z") };

    expect(reopened(cancelled)).toEqual({ outcome: null, reason: null, finishedAt: null });
  });
});
