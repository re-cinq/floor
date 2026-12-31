import { describe, expect, it } from "vitest";
import { fitsRecord } from "./record-caps.js";

describe("fitsRecord", () => {
  it.each([
    { sized: "65,536 bytes of one-byte characters", text: "a".repeat(65_525), fits: true },
    { sized: "65,537 bytes of one-byte characters", text: "a".repeat(65_526), fits: false },
    { sized: "65,537 bytes in 32,774 two-byte characters", text: "é".repeat(32_763), fits: false },
  ])("returns $fits for a body of $sized", ({ text, fits }) => {
    expect(fitsRecord({ text })).toBe(fits);
  });
});
