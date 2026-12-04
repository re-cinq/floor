import { describe, it, expect } from "vitest";
import { layoutWithElk } from "./elk-layout";
import { linesAlongside, linesOverLabels, linesThroughStations, linesThroughTitles, tinyTurns } from "./layout-geometry";
import { singleReviewDefinition, implementationDefinition, featurePlanningDefinition } from "./definition.fixtures";

const oneRowLines = [{ name: "singleReviewDefinition", definition: singleReviewDefinition }];

const wrappedLines = [
  { name: "implementationDefinition", definition: implementationDefinition },
  { name: "featurePlanningDefinition", definition: featurePlanningDefinition },
];

const withCompactVariants = (lines: typeof oneRowLines) =>
  lines.flatMap(({ name, definition }) => [
    { name, definition, compact: false },
    { name: `${name} compact`, definition, compact: true },
  ]);

const oneRowDefinitions = withCompactVariants(oneRowLines);
const wrappedDefinitions = withCompactVariants(wrappedLines);
const realDefinitions = [...oneRowDefinitions, ...wrappedDefinitions];

describe("layoutWithElk geometry", () => {
  it.each(realDefinitions)("routes no line of $name through a station", async ({ definition, compact }) => {
    expect(linesThroughStations(await layoutWithElk(definition, undefined, { compactStops: compact }))).toEqual([]);
  });

  it.each(realDefinitions)("draws no line of $name over a label", async ({ definition, compact }) => {
    expect(linesOverLabels(await layoutWithElk(definition, undefined, { compactStops: compact }))).toEqual([]);
  });

  it.each(realDefinitions)("draws no line of $name through a marker's title", async ({ definition, compact }) => {
    expect(linesThroughTitles(await layoutWithElk(definition, undefined, { compactStops: compact }))).toEqual([]);
  });

  it.each(realDefinitions)("draws no line of $name beside another line", async ({ definition, compact }) => {
    expect(linesAlongside(await layoutWithElk(definition, undefined, { compactStops: compact }), 6)).toEqual([]);
  });

  it.each(realDefinitions)("makes no turn under 16 px in $name", async ({ definition, compact }) => {
    expect(tinyTurns(await layoutWithElk(definition, undefined, { compactStops: compact }), 16)).toEqual([]);
  });

  it.each(oneRowDefinitions)("puts the entry of $name in the first column", async ({ definition, compact }) => {
    const { nodes } = await layoutWithElk(definition, undefined, { compactStops: compact });
    const centreXs = nodes.map((node) => node.x);
    const entry = nodes.find((node) => node.id === definition.entry);

    expect(entry && entry.x).toEqual(Math.min(...centreXs));
  });

  it.each(wrappedDefinitions)("puts the entry of $name leftmost among the stations level with it", async ({ definition, compact }) => {
    const { nodes } = await layoutWithElk(definition, undefined, { compactStops: compact });
    const entry = nodes.find((node) => node.id === definition.entry);
    const levelWithEntry = nodes.filter(
      (node) => entry && Math.abs(node.y - entry.y) < (node.height + entry.height) / 2,
    );

    expect(entry && entry.x).toEqual(Math.min(...levelWithEntry.map((node) => node.x)));
  });

  it.each(realDefinitions)("lays out $name the same on every run", async ({ definition, compact }) => {
    expect(await layoutWithElk(definition, undefined, { compactStops: compact })).toEqual(await layoutWithElk(definition, undefined, { compactStops: compact }));
  });
});
