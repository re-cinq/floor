import { describe, expect, it } from "vitest";
import { statusTone } from "./run-status-tone";

describe("statusTone", () => {
  it.each([
    { status: "running", ending: undefined, tone: "wait" },
    { status: "waiting", ending: undefined, tone: "wait" },
    { status: "settled", ending: { outcome: "finished" }, tone: "success" },
    { status: "settled", ending: { outcome: "failed" }, tone: "danger" },
    { status: "settled", ending: { outcome: "cancelled" }, tone: "danger" },
    { status: "stopped", ending: undefined, tone: "neutral" },
    { status: "settled", ending: { outcome: "error" }, tone: "danger" },
    { status: "settled", ending: { outcome: "iteration_max" }, tone: "danger" },
  ] as const)("returns $tone for status $status ending $ending", ({ status, ending, tone }) => {
    expect(statusTone({ status, ending })).toBe(tone);
  });
});
