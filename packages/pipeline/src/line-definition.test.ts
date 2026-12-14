import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readPipelineFile } from "./file.js";
import { lineDefinitionOf } from "./line-definition.js";

const REVIEW_LOOP_PATH = new URL("../../../examples/cookbook/review-loop/assembly-line.yaml", import.meta.url);

const HOST_STATION_LINE = `
line:
  id: code-review
  entry: review
  exit: done
  nodes:
    - { id: review, station: reviewer }
    - { id: done }
  edges:
    - { from: review, to: done, on: success }
stations: {}
`;

describe("lineDefinitionOf", () => {
  it("draws a node as a marker when its station is not in the file", () => {
    const definition = lineDefinitionOf(readPipelineFile(HOST_STATION_LINE));

    expect(definition.nodes).toEqual([
      { id: "review", type: "marker", station: "reviewer" },
      { id: "done", type: "marker" },
    ]);
  });

  it("throws when the file holds no line", () => {
    const file = readPipelineFile("stations: {}");

    expect(() => lineDefinitionOf(file)).toThrow(new Error("the file holds no assembly line"));
  });

  it("throws when the line names no entry", () => {
    const file = readPipelineFile(`
line:
  id: code-review
  exit: done
  nodes:
    - { id: done }
  edges: []
stations: {}
`);

    expect(() => lineDefinitionOf(file)).toThrow(new Error("the line names no entry"));
  });

  it("throws when the line names no exit", () => {
    const file = readPipelineFile(`
line:
  id: code-review
  entry: review
  nodes:
    - { id: review }
  edges: []
stations: {}
`);

    expect(() => lineDefinitionOf(file)).toThrow(new Error("the line names no exit"));
  });

  it("draws the review-loop example with station kinds, markers and iteration limits", () => {
    const definition = lineDefinitionOf(readPipelineFile(readFileSync(REVIEW_LOOP_PATH, "utf8")));

    const { nodes, edges, ...header } = definition;

    expect({
      header,
      nodes: nodes.map(({ id, type, station }) => [id, type, station]),
      edges: edges.map(({ from, on, to, iterationMax }) => [from, on, to, iterationMax]),
    }).toEqual({
      header: { name: "review-loop", description: "", version: 1, entry: "write", exit: "done", fail: "abandoned" },
      nodes: [
        ["write", "agent", "draft-writer"],
        ["review", "human", "reviewer"],
        ["done", "marker", undefined],
        ["abandoned", "marker", undefined],
      ],
      edges: [
        ["write", "success", "review", undefined],
        ["write", "failed", "abandoned", undefined],
        ["review", "approved", "done", undefined],
        ["review", "changes_requested", "write", 3],
      ],
    });
  });
});
