import { describe, expect, it } from "vitest";
import type { AssemblyLineDefinition } from "../assembly-line-definition";
import { lineOf } from "./bands.fixtures";
import { limitedSideBandsOf, sideBandsOf } from "./side-bands";

describe("sideBandsOf", () => {
  it("gives one assignment with every side station in band 0 for 1 band", () => {
    expect(sideBandsOf(["lint", "docs"], 1)).toEqual([
      new Map([
        ["lint", 0],
        ["docs", 0],
      ]),
    ]);
  });

  it("gives the four assignments with the first station varying slowest for 2 side stations and 2 bands", () => {
    expect(sideBandsOf(["a", "b"], 2)).toEqual([
      new Map([
        ["a", 0],
        ["b", 0],
      ]),
      new Map([
        ["a", 0],
        ["b", 1],
      ]),
      new Map([
        ["a", 1],
        ["b", 0],
      ]),
      new Map([
        ["a", 1],
        ["b", 1],
      ]),
    ]);
  });
});

describe("limitedSideBandsOf", () => {
  const main = ["m0", "m1", "m2", "m3", "m4", "m5"];
  const manySides = [...Array(11).keys()].map((index) => `s${index}`);

  function joins(mainId: string, sideIds: string[], direction: "out" | "in" = "out"): AssemblyLineDefinition["edges"] {
    return sideIds.map((sideId) => (direction === "out" ? { from: mainId, to: sideId, on: "success" } : { from: sideId, to: mainId, on: "success" }));
  }

  function limitedFor(sideIds: string[], edges: AssemblyLineDefinition["edges"], bandCount = 3): Map<string, number>[] {
    return limitedSideBandsOf({ stubbed: lineOf("limited", [...main, ...sideIds], edges), main, sideIds, bandCount });
  }

  function allIn(sideIds: string[], band: number): Map<string, number> {
    return new Map(sideIds.map((sideId) => [sideId, band]));
  }

  it("equals sideBandsOf for 2 side stations and 2 bands", () => {
    expect(limitedFor(["a", "b"], [], 2)).toEqual(sideBandsOf(["a", "b"], 2));
  });

  it("puts 11 side stations joined to m2 only in band 1", () => {
    expect(limitedFor(manySides, joins("m2", manySides))).toEqual([allIn(manySides, 1)]);
  });

  it("gives 2 side stations joined to m0 and m4 bands 0 and 2 in every combination", () => {
    const flexible = ["x", "y"];
    const fixed = manySides.slice(0, 9);
    const assignmentOf = (xBand: number, yBand: number) => new Map([...allIn(fixed, 1), ["x", xBand], ["y", yBand]]);
    const edges = [...joins("m0", flexible), ...joins("m4", flexible), ...joins("m2", fixed)];

    expect(limitedFor([...flexible, ...fixed], edges)).toEqual([assignmentOf(0, 0), assignmentOf(0, 2), assignmentOf(2, 0), assignmentOf(2, 2)]);
  });

  it("puts 11 side stations with no main neighbour in band 0", () => {
    expect(limitedFor(manySides, [])).toEqual([allIn(manySides, 0)]);
  });

  it("puts 11 side stations running into m4 in band 2", () => {
    expect(limitedFor(manySides, joins("m4", manySides, "in"))).toEqual([allIn(manySides, 2)]);
  });

  it("gives one assignment in band 0 for 11 side stations joined to m0 and m2 in bands 0 and 1", () => {
    expect(limitedFor(manySides, [...joins("m0", manySides), ...joins("m2", manySides)])).toEqual([allIn(manySides, 0)]);
  });
});
