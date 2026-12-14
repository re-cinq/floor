// Pure: the line of a pipeline file as the graph draws it.
import type { StationKind } from "@re-cinq/floor-contracts";
import type { AssemblyLineDefinition, DefinitionEdge, DefinitionNode } from "@re-cinq/floor-graph/svg";
import { enforce } from "./collection/enforce.js";
import type { PipelineFile } from "./file.js";
import { fieldsOf, listOf, type Fields } from "./shape.js";

export function lineDefinitionOf(file: PipelineFile): AssemblyLineDefinition {
  const { line } = file;
  enforce(line, "the file holds no assembly line");
  const stations = fieldsOf(file.stations);
  const entry = namedBy(line, "entry");
  const exit = namedBy(line, "exit");
  const fail = typeof line.fail === "string" ? { fail: line.fail } : {};

  return {
    name: line.id,
    description: "",
    version: 1,
    entry,
    exit,
    ...fail,
    nodes: listOf(line.nodes).map((node) => nodeOf(node, stations)),
    edges: listOf(line.edges).map(edgeOf),
  };
}

function namedBy(line: Fields, key: "entry" | "exit"): string {
  const name = line[key];
  enforce(typeof name === "string", `the line names no ${key}`);

  return name;
}

function nodeOf(node: Fields, stations: Fields): DefinitionNode {
  const station = typeof node.station === "string" && node.station ? { station: node.station } : {};
  const kind = fieldsOf(stations[station.station ?? ""]).kind as StationKind | undefined;

  return { id: String(node.id), type: kind ?? "marker", ...station };
}

function edgeOf(edge: Fields): DefinitionEdge {
  const iterationMax = typeof edge.iteration_max === "number" ? { iterationMax: edge.iteration_max } : {};

  return { from: String(edge.from), to: String(edge.to), on: String(edge.on), ...iterationMax };
}
