import { describe, expect, it } from "vitest";
import { bandCountFor, type BandEstimate } from "./band-count";

const estimates: readonly BandEstimate[] = [
  { count: 1, width: 1800, height: 300 },
  { count: 2, width: 960, height: 700 },
  { count: 3, width: 700, height: 1100 },
];

const counts = [1, 2, 3];

describe("bandCountFor", () => {
  it("picks 1 band when there is no box", () => {
    expect(bandCountFor({ counts, estimateOf: estimateFromFixture })).toBe(1);
  });

  it("picks 2 bands for a square box", () => {
    expect(bandCountFor({ counts, estimateOf: estimateFromFixture }, { aspect: 1 })).toBe(2);
  });

  it("picks 2 bands for a 1000 wide box, the fewest that still read at scale 0.8", () => {
    expect(bandCountFor({ counts, estimateOf: estimateFromFixture }, { width: 1000 })).toBe(2);
  });

  it("picks 3 bands for a 400 wide box, where none read at scale 0.8 and the narrowest scrolls least", () => {
    expect(bandCountFor({ counts, estimateOf: estimateFromFixture }, { width: 400 })).toBe(3);
  });

  it("throws No band estimates to choose from for no counts in a square box", () => {
    expect(() => bandCountFor({ counts: [], estimateOf: estimateFromFixture }, { aspect: 1 })).toThrow(
      new Error("No band estimates to choose from"),
    );
  });

  it.each([{ width: 0 }, { width: Number.NaN }])("picks 1 band for an unmeasured box of width $width", (box) => {
    expect(bandCountFor({ counts, estimateOf: estimateFromFixture }, box)).toBe(1);
  });

  it("asks only for count 1 and picks it in a 1500 wide box, where 1 band already reads", () => {
    const asked: number[] = [];
    bandCountFor({ counts, estimateOf: recordingEstimateOf(asked) }, { width: 1500 });

    expect(asked).toEqual([1]);
  });

  it("asks for counts 1 and 2 only in a 1000 wide box, where 2 bands are the first that read", () => {
    const asked: number[] = [];
    bandCountFor({ counts, estimateOf: recordingEstimateOf(asked) }, { width: 1000 });

    expect(asked).toEqual([1, 2]);
  });

  it("asks for every count in a square box, where the aspect decides", () => {
    const asked: number[] = [];
    bandCountFor({ counts, estimateOf: recordingEstimateOf(asked) }, { aspect: 1 });

    expect(asked).toEqual([1, 2, 3]);
  });
});

function recordingEstimateOf(asked: number[]): (count: number) => BandEstimate {
  return (count) => {
    asked.push(count);

    return estimateFromFixture(count);
  };
}

function estimateFromFixture(count: number): BandEstimate {
  return estimates[count - 1];
}
