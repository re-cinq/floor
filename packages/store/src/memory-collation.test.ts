import { expect, it } from "vitest";
import { compareText } from "./memory-collation.js";

it.each([
  { left: "pr-z", right: "pr-z", sign: 0 },
  { left: "Ａ", right: "\u{1F600}", sign: -1 },
  { left: "\u{1F600}", right: "Ａ", sign: 1 },
  { left: "\u{1F600}a", right: "\u{1F600}b", sign: -1 },
  { left: "\u{1F600}", right: "\u{1F600}a", sign: -1 },
])("compareText answers $sign for $left against $right in code point order", ({ left, right, sign }) => {
  expect(Math.sign(compareText(left, right))).toEqual(sign);
});
