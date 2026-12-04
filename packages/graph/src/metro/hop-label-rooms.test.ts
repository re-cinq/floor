import { describe, expect, it } from "vitest";
import type { BandStation } from "./band-station";
import { hopLabelRoomsOf } from "./hop-label-rooms";
import { markerLine } from "./line.fixtures";

const cardSize = { width: 144, height: 72 };
const bandZeroStations: [string, BandStation][] = [
  ["a", { id: "a", band: 0, side: false, x: 72, y: 36, ...cardSize }],
  ["b", { id: "b", band: 0, side: false, x: 312, y: 36, ...cardSize }],
];

describe("hopLabelRoomsOf", () => {
  it("returns the 58 by 16 label box 3 px above the a to b hop and none for the failure edge when a and b share band 0", () => {
    const definition = markerLine({
      entry: "a",
      exit: "b",
      nodeIds: ["a", "b", "c"],
      edges: [["a", "b", "success"], ["a", "c", "failure"]],
    });
    const stations = new Map<string, BandStation>([
      ...bandZeroStations,
      ["c", { id: "c", band: 0, side: true, x: 72, y: 150, ...cardSize }],
    ]);
    const labelSizes = new Map([["a|b|success", { width: 58, height: 16 }]]);

    expect(hopLabelRoomsOf(definition, stations, labelSizes)).toEqual([{ left: 163, top: 17, right: 221, bottom: 33 }]);
  });

  it("returns rooms for a to b and c to d, centred between d's east and c's west borders, and none for the b to c drop between bands", () => {
    const definition = markerLine({
      entry: "a",
      exit: "d",
      nodeIds: ["a", "b", "c", "d"],
      edges: [["a", "b", "success"], ["b", "c", "success"], ["c", "d", "success"]],
    });
    const stations = new Map<string, BandStation>([
      ...bandZeroStations,
      ["c", { id: "c", band: 1, side: false, x: 312, y: 228, ...cardSize }],
      ["d", { id: "d", band: 1, side: false, x: 72, y: 228, ...cardSize }],
    ]);
    const labelSize = { width: 58, height: 16 };
    const labelSizes = new Map([["a|b|success", labelSize], ["b|c|success", labelSize], ["c|d|success", labelSize]]);

    expect(hopLabelRoomsOf(definition, stations, labelSizes)).toEqual([
      { left: 163, top: 17, right: 221, bottom: 33 },
      { left: 163, top: 209, right: 221, bottom: 225 },
    ]);
  });

  it("returns the label box centred at 180 between b's east and a's west borders when the band 0 hop runs east to west across cards of different widths", () => {
    const definition = markerLine({ entry: "a", exit: "b", nodeIds: ["a", "b"], edges: [["a", "b", "success"]] });
    const stations = new Map<string, BandStation>([
      ["a", { id: "a", band: 0, side: false, x: 312, y: 36, width: 144, height: 72 }],
      ["b", { id: "b", band: 0, side: false, x: 60, y: 36, width: 120, height: 72 }],
    ]);
    const labelSizes = new Map([["a|b|success", { width: 58, height: 16 }]]);

    expect(hopLabelRoomsOf(definition, stations, labelSizes)).toEqual([{ left: 151, top: 17, right: 209, bottom: 33 }]);
  });

  it("refuses the a to b hop when labelSizes has no size for a|b|success", () => {
    const definition = markerLine({ entry: "a", exit: "b", nodeIds: ["a", "b"], edges: [["a", "b", "success"]] });

    expect(() => hopLabelRoomsOf(definition, new Map(bandZeroStations), new Map())).toThrow(new Error("The hop a|b|success has no label size"));
  });

  it("refuses the a to b hop when neither a nor b is placed", () => {
    const definition = markerLine({ entry: "a", exit: "b", nodeIds: ["a", "b"], edges: [["a", "b", "success"]] });
    const labelSizes = new Map([["a|b|success", { width: 58, height: 16 }]]);

    expect(() => hopLabelRoomsOf(definition, new Map(), labelSizes)).toThrow(new Error("The hop a|b|success has no placed station at one end"));
  });

  it("refuses the a to b hop when a is placed and b is not", () => {
    const definition = markerLine({ entry: "a", exit: "b", nodeIds: ["a", "b"], edges: [["a", "b", "success"]] });
    const labelSizes = new Map([["a|b|success", { width: 58, height: 16 }]]);

    expect(() => hopLabelRoomsOf(definition, new Map(bandZeroStations.slice(0, 1)), labelSizes)).toThrow(new Error("The hop a|b|success has no placed station at one end"));
  });
});
