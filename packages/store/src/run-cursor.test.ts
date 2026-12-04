import { describe, expect, it } from "vitest";
import { dateOfCursorText } from "./run-cursor.js";

describe("dateOfCursorText", () => {
  it("reads an offset written with minutes", () => {
    expect(dateOfCursorText("2026-03-01 00:00:00.123+05:30")).toEqual(new Date("2026-02-28T18:30:00.123Z"));
  });

  it("reads an offset written without minutes", () => {
    expect(dateOfCursorText("2026-03-01 00:00:00.123+00")).toEqual(new Date("2026-03-01T00:00:00.123Z"));
  });
});
