import { describe, it, expect } from "vitest";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import { firstDrawingsOf, improvedDrawingOf, layoutMetro, shortestWiredPlacements } from "./metro-layout";
import { lineOf } from "./metro/bands.fixtures";
import { lineToDrawOf } from "./metro/line-to-draw";
import { stubbedDefinitionOf } from "./metro/stubbed-line";

const crowdedLoops = Array.from({ length: 12 }, (unused, index) => ({ from: "a", to: "a", on: `l${index}-${"z".repeat(40)}` }));

const crowdedLine = lineOf("crowded-loops", ["a", "b"], [{ from: "a", to: "b", on: "ok" }, ...crowdedLoops]);

function drawnFrom(definition: AssemblyLineDefinition): ReturnType<typeof lineToDrawOf> {
  return lineToDrawOf(definition, stubbedDefinitionOf(definition), undefined, {});
}

function crowdedPlacements(line: ReturnType<typeof drawnFrom>): { cramped: ReturnType<typeof shortestWiredPlacements>[number]; roomy: ReturnType<typeof shortestWiredPlacements>[number] } {
  const [cramped] = shortestWiredPlacements(line, 1);
  const stations = new Map(cramped.stations);
  const card = cramped.stations.get("a") ?? { id: "a", band: 0, side: false, x: 0, y: 0, width: 0, height: 0 };
  stations.set("a", { ...card, width: card.width * 4, height: card.height * 4 });

  return { cramped, roomy: { ...cramped, stations } };
}

describe("layoutMetro failures", () => {
  it("refuses with no placement that can be routed when twelve self lines crowd station a", async () => {
    await expect(layoutMetro(crowdedLine)).rejects.toThrow(new Error("Line crowded-loops has no placement that can be routed"));
  });

  it("keeps the first-pass drawing when the second pass throws", () => {
    const line = drawnFrom(lineOf("two", ["a", "b"], [{ from: "a", to: "b", on: "ok" }]));
    const [first] = firstDrawingsOf(shortestWiredPlacements(line, 1), line);
    const refusing = { ...first, pass: { lines: first.pass.lines, withFewerCrossings: () => { throw new Error("no route"); } } };

    expect(improvedDrawingOf(refusing, line)).toBe(refusing);
  });

  it("keeps the first-pass drawing when the second pass leaves a|b|ok without room for its label", () => {
    const line = drawnFrom(lineOf("two", ["a", "b"], [{ from: "a", to: "b", on: "ok" }]));
    const [first] = firstDrawingsOf(shortestWiredPlacements(line, 1), line);
    const [{ key, points }] = first.pass.lines;
    const cramping = { ...first, pass: { lines: first.pass.lines, withFewerCrossings: () => [{ key, points: [points[0], points[0]] }] } };

    expect(improvedDrawingOf(cramping, line)).toBe(cramping);
  });

  it("keeps the second-pass drawing when it has 0 crossings and the first has 1", () => {
    const line = drawnFrom(lineOf("two", ["a", "b"], [{ from: "a", to: "b", on: "ok" }]));
    const [first] = firstDrawingsOf(shortestWiredPlacements(line, 1), line);
    const crossing = { ...first, crossings: 1, pass: { lines: first.pass.lines, withFewerCrossings: () => [...first.pass.lines] } };
    const improved = improvedDrawingOf(crossing, line);

    expect({ keptFirst: improved === crossing, crossings: improved.crossings }).toEqual({ keptFirst: false, crossings: 0 });
  });

  it("keeps the second-pass drawing when it has 0 useless turns and the first has 1, their crossings equal", () => {
    const line = drawnFrom(lineOf("two", ["a", "b"], [{ from: "a", to: "b", on: "ok" }]));
    const [first] = firstDrawingsOf(shortestWiredPlacements(line, 1), line);
    const turning = { ...first, uselessTurns: 1, pass: { lines: first.pass.lines, withFewerCrossings: () => [...first.pass.lines] } };
    const improved = improvedDrawingOf(turning, line);

    expect({ keptFirst: improved === turning, uselessTurns: improved.uselessTurns }).toEqual({ keptFirst: false, uselessTurns: 0 });
  });

  it("keeps the first-pass drawing when the second pass ranks the same", () => {
    const line = drawnFrom(lineOf("two", ["a", "b"], [{ from: "a", to: "b", on: "ok" }]));
    const [first] = firstDrawingsOf(shortestWiredPlacements(line, 1), line);
    const unchanged = { ...first, pass: { lines: first.pass.lines, withFewerCrossings: () => [...first.pass.lines] } };

    expect(improvedDrawingOf(unchanged, line)).toBe(unchanged);
  });

  it("keeps the 8 shortest-wired of the 16 placements of four side stations in two bands, shortest first", () => {
    const sides = ["s0", "s1", "s2", "s3"];
    const line = drawnFrom(lineOf("many-sides", ["a", "b", "c", ...sides, "d"], [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      { from: "c", to: "d", on: "success" },
      ...sides.map((side, index) => ({ from: index < 2 ? "a" : "d", to: side, on: "fail" })),
    ]));
    const wires = shortestWiredPlacements(line, 2).map(({ wire }) => wire);

    expect({ kept: wires.length, wires }).toEqual({ kept: 8, wires: [...wires].sort((first, second) => first - second) });
  });

  it("draws only the roomy placement when routing the cramped one throws", () => {
    const line = drawnFrom(crowdedLine);
    const { cramped, roomy } = crowdedPlacements(line);

    expect(firstDrawingsOf([cramped, roomy], line).map(({ placement }) => placement)).toEqual([roomy]);
  });
});
