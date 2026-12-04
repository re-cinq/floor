import { describe, expect, it } from "vitest";
import type { DefinitionEdge } from "../assembly-line-definition";
import { implementationDefinition } from "../definition.fixtures";
import { gridCardSize, lineOf, requestFor, sideCardNearDropRequest } from "./bands.fixtures";
import { placedAt, type CardSize } from "./band-station";
import { placeBands, type BandRequest } from "./bands";

const reviewAtOrigin = ["review", { id: "review", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }] as const;
const firstBandAndDrop = [
  ["implement", { id: "implement", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }],
  ["validate", { id: "validate", band: 0, side: false, x: 360, y: 24, width: 144, height: 48 }],
  ["push", { id: "push", band: 1, side: false, x: 360, y: 168, width: 144, height: 48 }],
] as const;
const eastboundBandZero = [
  ["implement", { id: "implement", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }],
  ["validate", { id: "validate", band: 0, side: false, x: 360, y: 24, width: 144, height: 48 }],
  ["push", { id: "push", band: 0, side: false, x: 600, y: 24, width: 144, height: 48 }],
] as const;
const eastboundReview = ["review", { id: "review", band: 0, side: false, x: 828, y: 24, width: 144, height: 48 }] as const;
const stationA = ["a", { id: "a", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }] as const;
const bAfter168Gap = new Map([stationA, ["b", { id: "b", band: 0, side: false, x: 384, y: 24, width: 144, height: 48 }]]);
const reviewAndDoneSizes = new Map([["review", gridCardSize], ["done", gridCardSize]]);
const sideCardNearDropMainStations = [
  stationA,
  ["b", { id: "b", band: 0, side: false, x: 312, y: 24, width: 144, height: 48 }],
  ["c", { id: "c", band: 1, side: false, x: 312, y: 312, width: 144, height: 48 }],
  ["d", { id: "d", band: 1, side: false, x: 72, y: 312, width: 144, height: 48 }],
] as const;

function twoStationRequest(secondLine: DefinitionEdge): BandRequest {
  return requestFor({
    definition: lineOf("loop", ["a", "b"], [{ from: "a", to: "b", on: "success" }, secondLine]),
    main: ["a", "b"],
    sizes: new Map([["a", gridCardSize], ["b", gridCardSize]]),
  });
}

function gapUnderMainRow(request: BandRequest): { gapUnderMainRow: number } {
  const { y: centreY, height } = placedAt(placeBands({ ...request, bandCount: 1 }), "s");

  return { gapUnderMainRow: centreY - height / 2 - 48 };
}

function sideCardNearDropPlacement(sideX: number): Map<string, unknown> {
  return new Map([...sideCardNearDropMainStations, ["s", { id: "s", band: 0, side: true, x: sideX, y: 168, width: 144, height: 48 }]]);
}

function implementationRequest(main: string[], bandCount: number): BandRequest {
  return requestFor({ definition: implementationDefinition, main, sizes: new Map(main.map((id) => [id, gridCardSize])), bandCount });
}

function implementationWithAddressRequest(bandCount: number): BandRequest {
  const main = ["implement", "validate", "push", "review", "retrospective", "done"];

  return {
    ...implementationRequest(main, bandCount),
    sizes: new Map([...main, "address"].map((id) => [id, gridCardSize])),
    sideBands: new Map([["address", 0]]),
  };
}

function overlappingSideRequest(addressSize: CardSize): BandRequest {
  const main = ["implement", "validate", "push", "review"];
  const sizes = new Map<string, CardSize>([...main, "retrospective"].map((id) => [id, gridCardSize]));

  return {
    ...implementationRequest(main, 1),
    sizes: sizes.set("address", addressSize),
    sideBands: new Map([["address", 0], ["retrospective", 0]]),
  };
}

describe("placeBands", () => {
  it("places nothing for a line with no main path", () => {
    expect(placeBands(requestFor({}))).toEqual(new Map());
  });

  it("places a lone main station with its card's top-left corner at the origin", () => {
    const request = requestFor({ main: ["review"], sizes: new Map([["review", gridCardSize]]) });

    expect(placeBands(request)).toEqual(new Map([["review", { id: "review", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }]]));
  });

  it("snaps a 130 × 50 card's centre to x 60, y 24 on the 12 px grid", () => {
    const request = requestFor({ main: ["review"], sizes: new Map([["review", { width: 130, height: 50 }]]) });

    expect(placeBands(request).get("review")).toEqual({ id: "review", band: 0, side: false, x: 60, y: 24, width: 130, height: 50 });
  });

  it("leaves 168 px between two main stations in one band when success, changes_requested and failed lines join them", () => {
    const request = requestFor({
      main: ["review", "done"],
      sizes: reviewAndDoneSizes,
    });

    expect(placeBands(request)).toEqual(
      new Map([
        reviewAtOrigin,
        ["done", { id: "done", band: 0, side: false, x: 384, y: 24, width: 144, height: 48 }],
      ]),
    );
  });

  it("leaves 168 px between two main stations when a changes_requested line joins them back", () => {
    expect(placeBands(twoStationRequest({ from: "b", to: "a", on: "changes_requested" }))).toEqual(bAfter168Gap);
  });

  it("leaves 168 px between two main stations when a second line for changes_requested runs the same way as success", () => {
    expect(placeBands(twoStationRequest({ from: "a", to: "b", on: "changes_requested" }))).toEqual(bAfter168Gap);
  });

  it("leaves 84 px for the always label between two main stations in one band", () => {
    const request = requestFor({
      definition: implementationDefinition,
      main: ["push", "review"],
      sizes: new Map([["push", gridCardSize], ["review", gridCardSize]]),
    });

    expect(placeBands(request)).toEqual(
      new Map([
        ["push", { id: "push", band: 0, side: false, x: 72, y: 24, width: 144, height: 48 }],
        ["review", { id: "review", band: 0, side: false, x: 300, y: 24, width: 144, height: 48 }],
      ]),
    );
  });

  it("drops the second of two main stations straight below the first when there are two bands", () => {
    const request = requestFor({
      main: ["review", "done"],
      sizes: reviewAndDoneSizes,
      bandCount: 2,
    });

    expect(placeBands(request)).toEqual(
      new Map([
        reviewAtOrigin,
        ["done", { id: "done", band: 1, side: false, x: 72, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("runs the second band back east to west, starting under the last station of the first", () => {
    const request = implementationRequest(["implement", "validate", "push", "review"], 2);

    expect(placeBands(request)).toEqual(
      new Map([
        ...firstBandAndDrop,
        ["review", { id: "review", band: 1, side: false, x: 72, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("widens the gap between two columns to the 144 px a lower band's always · max 2 label needs", () => {
    const ids = ["a", "b", "c", "d"];
    const request = requestFor({
      definition: lineOf("wide-lower-hop", ids, [
        { from: "a", to: "b", on: "success" },
        { from: "b", to: "c", on: "success" },
        { from: "c", to: "d", on: "always", iterationMax: 2 },
      ]),
      main: ids,
      sizes: new Map(ids.map((id) => [id, gridCardSize])),
      bandCount: 2,
    });

    expect(placeBands(request)).toEqual(
      new Map([
        stationA,
        ["b", { id: "b", band: 0, side: false, x: 360, y: 24, width: 144, height: 48 }],
        ["c", { id: "c", band: 1, side: false, x: 360, y: 168, width: 144, height: 48 }],
        ["d", { id: "d", band: 1, side: false, x: 72, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("widens a column to the 192 px card a lower band puts in it", () => {
    const ids = ["implement", "validate", "push", "review"];
    const request = requestFor({
      definition: implementationDefinition,
      main: ids,
      sizes: new Map(ids.map((id) => [id, id === "review" ? { width: 192, height: 48 } : gridCardSize])),
      bandCount: 2,
    });

    expect(placeBands(request)).toEqual(
      new Map([
        ["implement", { id: "implement", band: 0, side: false, x: 96, y: 24, width: 144, height: 48 }],
        ["validate", { id: "validate", band: 0, side: false, x: 408, y: 24, width: 144, height: 48 }],
        ["push", { id: "push", band: 1, side: false, x: 408, y: 168, width: 144, height: 48 }],
        ["review", { id: "review", band: 1, side: false, x: 96, y: 168, width: 192, height: 48 }],
      ]),
    );
  });

  it("splits 5 main stations over 4 bands as 2, 1, 1, 1, each band starting under the last", () => {
    const request = implementationRequest(["implement", "validate", "push", "review", "retrospective"], 4);

    expect(placeBands(request)).toEqual(
      new Map([
        ...firstBandAndDrop,
        ["review", { id: "review", band: 2, side: false, x: 360, y: 312, width: 144, height: 48 }],
        ["retrospective", { id: "retrospective", band: 3, side: false, x: 360, y: 456, width: 144, height: 48 }],
      ]),
    );
  });

  it("centres a side station 96 px under the two main stations it connects to", () => {
    const request = implementationWithAddressRequest(1);

    expect(placeBands(request)).toEqual(
      new Map([
        ...eastboundBandZero,
        eastboundReview,
        ["retrospective", { id: "retrospective", band: 0, side: false, x: 1068, y: 24, width: 144, height: 48 }],
        ["done", { id: "done", band: 0, side: false, x: 1296, y: 24, width: 144, height: 48 }],
        ["address", { id: "address", band: 0, side: true, x: 600, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("moves the second of two overlapping side stations east until 96 px separate their cards", () => {
    const request = overlappingSideRequest(gridCardSize);

    expect(placeBands(request)).toEqual(
      new Map([
        ...eastboundBandZero,
        eastboundReview,
        ["retrospective", { id: "retrospective", band: 0, side: true, x: 576, y: 168, width: 144, height: 48 }],
        ["address", { id: "address", band: 0, side: true, x: 816, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("rounds a 130 × 48 side card moved east for the 96 px gap up to x 816 on the 12 px grid", () => {
    const request = overlappingSideRequest({ width: 130, height: 48 });

    expect(placeBands(request).get("address")).toEqual({ id: "address", band: 0, side: true, x: 816, y: 168, width: 130, height: 48 });
  });

  it("starts the next band 96 px below the side row of the band above", () => {
    const request = implementationWithAddressRequest(2);

    expect(placeBands(request)).toEqual(
      new Map([
        ...eastboundBandZero,
        ["review", { id: "review", band: 1, side: false, x: 600, y: 312, width: 144, height: 48 }],
        ["retrospective", { id: "retrospective", band: 1, side: false, x: 360, y: 312, width: 144, height: 48 }],
        ["done", { id: "done", band: 1, side: false, x: 72, y: 312, width: 144, height: 48 }],
        ["address", { id: "address", band: 0, side: true, x: 480, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("moves a side card that would sit on the drop to the next band 36 px clear of it", () => {
    const request = sideCardNearDropRequest("side-card-on-drop", [
      { from: "b", to: "s", on: "failed" },
      { from: "s", to: "c", on: "always" },
    ]);

    expect(placeBands(request)).toEqual(sideCardNearDropPlacement(420));
  });

  it.each([
    { side: "east", name: "wide-side-card-east-of-drop", towardsDrop: [{ from: "b", to: "s", on: "failed" }], expectedX: 420, direction: "up" },
    { side: "west", name: "wide-side-card-west-of-drop", towardsDrop: [{ from: "a", to: "s", on: "failed" }, { from: "b", to: "s", on: "failed" }], expectedX: 204, direction: "down" },
  ])("rounds a 130 × 48 side card moved $side of the drop $direction to x $expectedX on the 12 px grid", ({ name, towardsDrop, expectedX }) => {
    const request = sideCardNearDropRequest(name, [...towardsDrop, { from: "s", to: "c", on: "always" }]);
    const sizes = new Map(request.sizes).set("s", { width: 130, height: 48 });

    expect(placeBands({ ...request, sizes }).get("s")).toEqual({ id: "s", band: 0, side: true, x: expectedX, y: 168, width: 130, height: 48 });
  });

  it("moves a side card centred west of the drop 36 px clear to the west", () => {
    const request = sideCardNearDropRequest("side-card-west-of-drop", [
      { from: "a", to: "s", on: "failed" },
      { from: "b", to: "s", on: "failed" },
      { from: "s", to: "c", on: "always" },
    ]);

    expect(placeBands(request)).toEqual(sideCardNearDropPlacement(204));
  });

  it("puts a side station with no main neighbour under the middle of its band", () => {
    const request = { ...sideCardNearDropRequest("unconnected-side-card", []), bandCount: 1 };

    expect(placeBands(request)).toEqual(
      new Map([
        stationA,
        ["b", { id: "b", band: 0, side: false, x: 312, y: 24, width: 144, height: 48 }],
        ["c", { id: "c", band: 0, side: false, x: 552, y: 24, width: 144, height: 48 }],
        ["d", { id: "d", band: 0, side: false, x: 792, y: 24, width: 144, height: 48 }],
        ["s", { id: "s", band: 0, side: true, x: 432, y: 168, width: 144, height: 48 }],
      ]),
    );
  });

  it("snaps the centre y of a 144 × 50 side card to 168", () => {
    const request = { ...sideCardNearDropRequest("uneven-side-card", []), bandCount: 1 };
    const sizes = new Map(request.sizes).set("s", { width: 144, height: 50 });

    expect(placeBands({ ...request, sizes }).get("s")).toEqual({ id: "s", band: 0, side: true, x: 432, y: 168, width: 144, height: 50 });
  });

  it("centres 72, 120 and 72 px tall main cards of one band on y 60, so every hop runs straight", () => {
    const ids = ["a", "b", "c"];
    const heights = [72, 120, 72];
    const request = requestFor({
      definition: lineOf("uneven-main-cards", ids, [
        { from: "a", to: "b", on: "success" },
        { from: "b", to: "c", on: "success" },
      ]),
      main: ids,
      sizes: new Map(ids.map((id, index) => [id, { width: 144, height: heights[index] }])),
    });

    expect({ ys: ids.map((id) => placeBands(request).get(id)?.y) }).toEqual({ ys: [60, 60, 60] });
  });

  it("puts a side card 168 px under its main station when a 131 px changes_requested label needs 131 + 28 rounded up to 168", () => {
    const request = sideCardNearDropRequest("long-label-between-rows", [
      { from: "b", to: "s", on: "changes_requested" },
      { from: "s", to: "b", on: "failed" },
    ]);
    expect(gapUnderMainRow(request)).toEqual({ gapUnderMainRow: 168 });
  });

  it("puts a side card 168 px under its main row when its changes_requested and failed lines to b bundle although it also joins c", () => {
    const request = sideCardNearDropRequest("bundle-beside-other-neighbour", [
      { from: "b", to: "s", on: "changes_requested" },
      { from: "s", to: "b", on: "failed" },
      { from: "s", to: "c", on: "success" },
    ]);

    expect(gapUnderMainRow(request)).toEqual({ gapUnderMainRow: 168 });
  });

  it("puts band 1's main row 168 px under a side card when its changes_requested and failed lines to c bundle, the 131 px label needing 131 + 28 rounded up to 168", () => {
    const request = sideCardNearDropRequest("long-label-under-side-row", [
      { from: "c", to: "s", on: "changes_requested" },
      { from: "s", to: "c", on: "failed" },
    ]);
    const { s: sideCard, c: nextBandCard } = Object.fromEntries(placeBands(request));

    expect({ gapUnderSideRow: nextBandCard.y - nextBandCard.height / 2 - (sideCard.y + sideCard.height / 2) }).toEqual({ gapUnderSideRow: 168 });
  });
});
