import { describe, expect, it } from "vitest";
import { readFrame } from "./server-frames";

describe("readFrame", () => {
  it("gives an unreadable frame saying expected object, received undefined, for the text not json", () => {
    expect(readFrame("not json")).toEqual({ type: "unreadable", problem: "Invalid input: expected object, received undefined" });
  });
});
