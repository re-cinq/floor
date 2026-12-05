import { expect, it } from "vitest";
import { compareText } from "./memory-collation.js";

it("compareText answers 0 for equal strings", () => {
  expect(compareText("pr-z", "pr-z")).toEqual(0);
});
