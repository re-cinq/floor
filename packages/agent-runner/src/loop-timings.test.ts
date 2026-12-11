import { describe, expect, it } from "vitest";
import { loopTimingsFrom } from "./loop-timings.js";

describe("loopTimingsFrom", () => {
  it.each(["", "abc", "0", "-5"])('gives undefined for a field set to "%s"', (given) => {
    const timings = loopTimingsFrom({
      FLOOR_CLAIM_IDLE_MS: given,
      FLOOR_CLAIM_MAX_IDLE_MS: given,
      FLOOR_ENDED_AGENT_GRACE_MS: given,
      FLOOR_ENDED_AGENT_CHECK_MS: given,
    });

    expect(timings).toEqual({
      idleMs: undefined,
      maxIdleMs: undefined,
      endedGraceMs: undefined,
      endedCheckMs: undefined,
    });
  });

  it.each(["Infinity", "NaN", "   ", "5000abc"])(
    'gives undefined for a field set to "%s", which is no finite number',
    (given) => {
      const timings = loopTimingsFrom({
        FLOOR_CLAIM_MAX_IDLE_MS: given,
      });

      expect(timings).toEqual({
        idleMs: undefined,
        maxIdleMs: undefined,
        endedGraceMs: undefined,
        endedCheckMs: undefined,
      });
    },
  );

  it("gives undefined for every field when nothing is set", () => {
    expect(loopTimingsFrom({})).toEqual({
      idleMs: undefined,
      maxIdleMs: undefined,
      endedGraceMs: undefined,
      endedCheckMs: undefined,
    });
  });

  it("returns the four numbers when all four variables are set", () => {
    const env = {
      FLOOR_CLAIM_IDLE_MS: "50",
      FLOOR_CLAIM_MAX_IDLE_MS: "400",
      FLOOR_ENDED_AGENT_GRACE_MS: "1000",
      FLOOR_ENDED_AGENT_CHECK_MS: "250",
    };

    expect(loopTimingsFrom(env)).toEqual({
      idleMs: 50,
      maxIdleMs: 400,
      endedGraceMs: 1000,
      endedCheckMs: 250,
    });
  });
});
