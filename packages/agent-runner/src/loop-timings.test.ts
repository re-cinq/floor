import { describe, expect, it } from "vitest";
import { loopTimingsFrom } from "./loop-timings.js";

const allUnset = {
  idleMs: undefined,
  maxIdleMs: undefined,
  endedGraceMs: undefined,
  endedCheckMs: undefined,
};

describe("loopTimingsFrom", () => {
  it.each(["abc", "0", "-5", "Infinity", "NaN", "   ", "5000abc", "2147483648", "99999999999999999999", "2.5", "1e3", "0x10"])(
    'refuses FLOOR_CLAIM_IDLE_MS set to "%s"',
    (given) => {
      expect(() => loopTimingsFrom({ FLOOR_CLAIM_IDLE_MS: given })).toThrow(
        new Error(
          `FLOOR_CLAIM_IDLE_MS is a whole number of milliseconds from 1 to 2147483647, not "${given}"`,
        ),
      );
    },
  );

  it.each(["FLOOR_CLAIM_IDLE_MS", "FLOOR_CLAIM_MAX_IDLE_MS", "FLOOR_ENDED_AGENT_GRACE_MS", "FLOOR_ENDED_AGENT_CHECK_MS"])(
    'names %s when it is set to "0"',
    (name) => {
      expect(() => loopTimingsFrom({ [name]: "0" })).toThrow(
        new Error(`${name} is a whole number of milliseconds from 1 to 2147483647, not "0"`),
      );
    },
  );

  it("accepts FLOOR_CLAIM_IDLE_MS set to 2147483647", () => {
    expect(loopTimingsFrom({ FLOOR_CLAIM_IDLE_MS: "2147483647" })).toEqual({ ...allUnset, idleMs: 2147483647 });
  });

  it('gives undefined for every field set to ""', () => {
    const emptied = {
      FLOOR_CLAIM_IDLE_MS: "",
      FLOOR_CLAIM_MAX_IDLE_MS: "",
      FLOOR_ENDED_AGENT_GRACE_MS: "",
      FLOOR_ENDED_AGENT_CHECK_MS: "",
    };

    expect(loopTimingsFrom(emptied)).toEqual(allUnset);
  });

  it("gives undefined for every field when nothing is set", () => {
    expect(loopTimingsFrom({})).toEqual(allUnset);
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
