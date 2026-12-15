import { describe, expect, it } from "vitest";
import { formatUsd } from "./format-usd";

describe("formatUsd", () => {
  it.each([
    [0.0037, "$0.0037"],
    [0.1328, "$0.13"],
    [0.01, "$0.01"],
    [0, "$0.00"],
    [12, "$12.00"],
  ])("formats %s as %s", (amount, expected) => {
    expect(formatUsd(amount)).toBe(expected);
  });
});
