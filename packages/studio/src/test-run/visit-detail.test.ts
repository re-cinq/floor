import { describe, expect, it } from "vitest";
import { givenOf, transcriptOf } from "./visit-detail.js";

describe("transcriptOf", () => {
  it("gives the first line only, cut, for 3 lines of 600 KiB", () => {
    const line = "a".repeat(600 * 1024);

    expect(transcriptOf([line, line, line].join("\n"))).toEqual({
      lines: [{ stream: "stdout", text: line }],
      cut: true,
    });
  });
});

describe("givenOf", () => {
  it("gives topic tides as a value need with ref tides and size 5, when the bag is empty", () => {
    expect(givenOf({ topic: "tides" }, [], {})).toEqual([{ name: "topic", kind: "value", ref: "tides", size: 5 }]);
  });
});
