import { describe, expect, it } from "vitest";
import { lineOf, requestFor, sideCardNearDropRequest } from "./bands.fixtures";
import { placeBands, type BandRequest } from "./bands";

const cardSize = { width: 120, height: 60 };

function withSideBand(band: number): BandRequest {
  return { ...sideCardNearDropRequest("side-band-outside", []), sideBands: new Map([["s", band]]) };
}

describe("placeBands refusals", () => {
  it("refuses a main station without a card size", () => {
    const request = requestFor({ main: ["review"], sizes: new Map(), bandCount: 1 });

    expect(() => placeBands(request)).toThrow(new Error("Station review has no card size"));
  });

  it.each([
    { width: 0, height: 60 },
    { width: 120, height: 0 },
    { width: Infinity, height: 60 },
  ])("refuses a card of $width × $height", ({ width, height }) => {
    const request = requestFor({ main: ["review"], sizes: new Map([["review", { width, height }]]), bandCount: 1 });

    expect(() => placeBands(request)).toThrow(
      new Error(`Station review has a card of ${width} × ${height}; width and height must be positive and finite`),
    );
  });

  it("refuses 0 bands for a line of 2 main stations", () => {
    const request = requestFor({
      main: ["review", "done"],
      sizes: new Map([["review", cardSize], ["done", cardSize]]),
      bandCount: 0,
    });

    expect(() => placeBands(request)).toThrow(new Error("A line of 2 main stations needs from 1 to 2 bands, not 0"));
  });

  it("refuses 3 bands for a line of 2 main stations", () => {
    const request = requestFor({
      main: ["review", "done"],
      sizes: new Map([["review", cardSize], ["done", cardSize]]),
      bandCount: 3,
    });

    expect(() => placeBands(request)).toThrow(new Error("A line of 2 main stations needs from 1 to 2 bands, not 3"));
  });

  it("refuses 1.5 bands for a line of 2 main stations", () => {
    const request = requestFor({
      main: ["review", "done"],
      sizes: new Map([["review", cardSize], ["done", cardSize]]),
      bandCount: 1.5,
    });

    expect(() => placeBands(request)).toThrow(new Error("A line of 2 main stations needs from 1 to 2 bands, not 1.5"));
  });

  it("refuses 2 bands for a line of 0 main stations, naming 1 as the top", () => {
    const request = requestFor({ main: [], sizes: new Map(), bandCount: 2 });

    expect(() => placeBands(request)).toThrow(new Error("A line of 0 main stations needs from 1 to 1 bands, not 2"));
  });

  it("refuses side station s in band 2 of a line with bands 0 to 1", () => {
    expect(() => placeBands(withSideBand(2))).toThrow(new Error("Side station s names band 2, but the line has bands 0 to 1"));
  });

  it("refuses side station s in band -1 of a line with bands 0 to 1", () => {
    expect(() => placeBands(withSideBand(-1))).toThrow(new Error("Side station s names band -1, but the line has bands 0 to 1"));
  });

  it("refuses side station s in band 0.5 of a 2-band line", () => {
    expect(() => placeBands(withSideBand(0.5))).toThrow(new Error("Side station s names band 0.5, but the line has bands 0 to 1"));
  });

  it("refuses side station b that is already on the main line", () => {
    const request = { ...withSideBand(0), sideBands: new Map([["b", 0]]) };

    expect(() => placeBands(request)).toThrow(new Error("Station b is on the main line, so it cannot also sit in a side row"));
  });

  it("refuses main station review that has no hop to the next main station done", () => {
    const request = requestFor({
      definition: lineOf("unjoined", ["review", "done"], []),
      main: ["review", "done"],
      sizes: new Map([["review", cardSize], ["done", cardSize]]),
    });

    expect(() => placeBands(request)).toThrow(new Error("Main station review has no hop to the next main station"));
  });
});
