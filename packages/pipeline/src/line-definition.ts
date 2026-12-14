// Pure: the line of a pipeline file as the graph draws it.
import { nodeEvents } from "@re-cinq/floor-assembly-lines";
import type { LineBody, LineNode, StationKind } from "@re-cinq/floor-contracts";
import type { AssemblyLineDefinition, DefinitionNode } from "@re-cinq/floor-graph/svg";
import { z } from "zod";
import { enforce } from "./collection/enforce.js";
import { definitionSchemas } from "./definition-schemas.js";
import type { PipelineFile } from "./file.js";
import { fieldsOf, pipelineOf, type Fields } from "./shape.js";

const { lineBodySchema } = definitionSchemas(z.object);

export function lineDefinitionOf(file: PipelineFile): AssemblyLineDefinition {
  const { line } = file;
  enforce(line, "the file holds no assembly line");
  enforce(typeof line.entry === "string", "the line names no entry");
  enforce(typeof line.exit === "string", "the line names no exit");
  const stations = fieldsOf(file.stations);
  const body: LineBody = lineBodySchema.parse({ args: {}, ...pipelineOf(file).line?.body });

  return {
    name: line.id,
    description: "",
    version: 1,
    entry: body.entry,
    exit: body.exit,
    ...(body.fail === undefined ? {} : { fail: body.fail }),
    nodes: body.nodes.map((node) => nodeOf(body, node, stations)),
    edges: body.edges,
  };
}

function nodeOf(body: LineBody, node: LineNode, stations: Fields): DefinitionNode {
  const station = node.station ? { station: node.station } : {};
  const { kind, description } = fieldsOf(stations[node.station ?? ""]);
  const described = typeof description === "string" ? { description } : {};
  const fanout = node.fanout ? { fanout: node.fanout } : {};

  return {
    id: node.id,
    type: (kind as StationKind | undefined) ?? "marker",
    ...station,
    ...described,
    ...fanout,
    ...outsideStartOf(body, node),
  };
}

function outsideStartOf(body: LineBody, node: LineNode): Pick<DefinitionNode, "outsideStart"> {
  const outside = nodeEvents(body, node, [], new Map()).startedBy.find(({ origin }) => origin === "outside");

  return outside ? { outsideStart: outside.event } : {};
}
