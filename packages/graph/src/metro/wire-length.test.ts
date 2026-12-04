import { describe, expect, it } from "vitest";
import { lineOf } from "./bands.fixtures";
import type { BandStation } from "./band-station";
import { wireLengthOf } from "./wire-length";

describe("wireLengthOf", () => {
  it("refuses a line whose target station is not placed", () => {
    const definition = lineOf("pair", ["a", "b"], [{ from: "a", to: "b", on: "success" }]);
    const stations = new Map<string, BandStation>([["a", { id: "a", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }]]);

    expect(() => wireLengthOf(definition, stations)).toThrow(new Error("Station b is not placed yet"));
  });

  it("returns 280 for a 100 east, a 30 west 40 south and a 70 west 40 north edge", () => {
    const definition = lineOf("triangle", ["a", "b", "c"], [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      { from: "c", to: "a", on: "success" },
    ]);
    const stations = new Map<string, BandStation>([
      ["a", { id: "a", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }],
      ["b", { id: "b", band: 0, side: false, x: 172, y: 24, width: 144, height: 48 }],
      ["c", { id: "c", band: 1, side: false, x: 142, y: 64, width: 144, height: 48 }],
    ]);

    expect(wireLengthOf(definition, stations)).toBe(280);
  });
});
