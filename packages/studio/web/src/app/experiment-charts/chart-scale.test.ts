import { describe, expect, it } from "vitest";
import { decadesOf, dropRepeatedLabels, extent, scale, placeLabels, separateLabels, ticks } from "./chart-scale";

describe("chart-scale", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("scale maps a linear domain onto a range", () => {
    expect(scale([0, 10], [200, 100])(5)).toBe(150);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("scale maps a log domain by its logarithm", () => {
    expect(scale([1, 100], [0, 100], { log: true })(10)).toBeCloseTo(50);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("extent gives the smallest and largest value", () => {
    expect(extent([3, 1, 2])).toEqual([1, 3]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("extent widens one value by 10 % on each side", () => {
    expect(extent([10]).map((bound) => Math.round(bound * 100) / 100)).toEqual([9, 11]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("extent widens a single zero to plus and minus 0.1", () => {
    expect(extent([0])).toEqual([-0.1, 0.1]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("ticks gives round values inside the domain", () => {
    expect([ticks(0, 1, 5), ticks(0, 100, 5), ticks(3, 3, 5)]).toEqual([[0, 0.2, 0.4, 0.6, 0.8, 1], [0, 20, 40, 60, 80, 100], [3]]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("ticks gives none when no round value falls inside a narrow range", () => {
    expect(ticks(0.91, 0.99, 1)).toEqual([]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("separateLabels moves labels a gap apart and keeps the input order", () => {
    expect(separateLabels([50, 10, 11], 10, 0, 100)).toEqual([50, 10, 20]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#charts
  it("separateLabels keeps labels inside the bounds", () => {
    expect(separateLabels([99, 100], 10, 0, 100)).toEqual([90, 100]);
  });
});

describe("dropRepeatedLabels", () => {
  it("drops a tick whose label repeats the one before it", () => {
    expect(dropRepeatedLabels([1, 1.2, 2], (value) => `${Math.round(value)}`)).toEqual([1, 2]);
  });
});

describe("decadesOf", () => {
  it.each([
    [0.5, 200, [1, 10, 100]],
    [2, 5, []],
    [-0.1, 0.1, []],
  ])("lists the powers of ten between %s and %s as %j", (low, high, expected) => {
    expect(decadesOf(low, high)).toEqual(expected);
  });
});

describe("placeLabels", () => {
  const OPTIONS = { offset: 9, gap: 14 };

  it("puts a label right of its point when nothing is in the way", () => {
    expect(placeLabels([{ across: 100, down: 50, text: "abc" }], [50], OPTIONS)).toEqual([{ across: 109, down: 50, anchor: "start" }]);
  });

  it("puts a label left of its point when another point sits inside the right box", () => {
    const marks = [{ across: 100, down: 50, text: "abcd" }, { across: 120, down: 50, text: "e" }];

    expect(placeLabels(marks, [50, 64], OPTIONS)[0]).toEqual({ across: 91, down: 50, anchor: "end" });
  });

  it("moves a label down by the gap when points block both sides", () => {
    const marks = [{ across: 100, down: 50, text: "abcd" }, { across: 120, down: 50, text: "e" }, { across: 80, down: 50, text: "f" }];

    expect(placeLabels(marks, [50, 64, 78], OPTIONS)[0]).toEqual({ across: 109, down: 64, anchor: "start" });
  });

  it("moves a label down when the box on both sides meets an earlier label", () => {
    const marks = [{ across: 100, down: 50, text: "abcdefghijklmnopqrstuvwx" }, { across: 200, down: 200, text: "w" }];

    expect(placeLabels(marks, [50, 50], OPTIONS)[1]).toEqual({ across: 209, down: 64, anchor: "start" });
  });
});
