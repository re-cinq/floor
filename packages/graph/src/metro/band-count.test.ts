import { describe, expect, it } from "vitest";
import { bandCountFor, type BandEstimate } from "./band-count";

const estimates: readonly BandEstimate[] = [
  { count: 1, width: 1800, height: 300 },
  { count: 2, width: 960, height: 700 },
  { count: 3, width: 700, height: 1100 },
];

describe("bandCountFor", () => {
  it("picks 1 band when there is no box", () => {
    expect(bandCountFor(estimates)).toBe(1);
  });

  it("picks 2 bands for a square box", () => {
    expect(bandCountFor(estimates, { aspect: 1 })).toBe(2);
  });

  it("picks 2 bands for a 1000 wide box, the fewest that still read at scale 0.8", () => {
    expect(bandCountFor(estimates, { width: 1000 })).toBe(2);
  });

  it("picks 3 bands for a 400 wide box, where none read at scale 0.8 and the narrowest scrolls least", () => {
    expect(bandCountFor(estimates, { width: 400 })).toBe(3);
  });

  it("throws No band estimates to choose from for an empty list in a square box", () => {
    expect(() => bandCountFor([], { aspect: 1 })).toThrow(new Error("No band estimates to choose from"));
  });

  it.each([{ width: 0 }, { width: Number.NaN }])("picks 1 band for an unmeasured box of width $width", (box) => {
    expect(bandCountFor(estimates, box)).toBe(1);
  });
});
