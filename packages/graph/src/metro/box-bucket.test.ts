import { describe, it, expect } from "vitest";
import { aspectBucketOf, widthBucketOf } from "./box-bucket";

describe("widthBucketOf", () => {
  it("rounds a 1013 px wide box down to 1000", () => {
    expect(widthBucketOf({ width: 1013, height: 50 })).toEqual(1000);
  });

  it("puts 1039 px in the same bucket as 1000 px", () => {
    expect(widthBucketOf({ width: 1039, height: 50 })).toEqual(widthBucketOf({ width: 1000, height: 50 }));
  });

  it("returns undefined for a box not measured yet", () => {
    expect(widthBucketOf(null)).toBeUndefined();
  });

  it("returns undefined for a box with no width", () => {
    expect(widthBucketOf({ width: 0, height: 50 })).toBeUndefined();
  });
});

describe("aspectBucketOf", () => {
  it("rounds an 800x200 box to the 4:1 bucket", () => {
    expect(aspectBucketOf({ width: 800, height: 200 })).toEqual(4);
  });

  it("puts 810x200 in the same bucket as 800x200", () => {
    expect(aspectBucketOf({ width: 810, height: 200 })).toEqual(aspectBucketOf({ width: 800, height: 200 }));
  });

  it("returns undefined for a box not measured yet", () => {
    expect(aspectBucketOf(null)).toBeUndefined();
  });

  it("returns undefined for a box with no width", () => {
    expect(aspectBucketOf({ width: 0, height: 200 })).toBeUndefined();
  });

  it("returns undefined for a box with no height", () => {
    expect(aspectBucketOf({ width: 800, height: 0 })).toBeUndefined();
  });
});
