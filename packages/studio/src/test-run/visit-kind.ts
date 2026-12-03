// What opening a node of the line means in a local test run: an agent runs, a service runs, a person stands in, or nothing happens.
import { nodeAt, stationOfNode, type TestLine } from "./test-line.js";

export type VisitKind = "agent" | "service" | "stand-in" | "marker";

export function visitKindOf(line: TestLine, nodeId: string): VisitKind {
  const node = nodeAt(line, nodeId);

  if (node.station === undefined) {
    return "marker";
  }

  const stationKind = stationOfNode(line, node).kind;

  return stationKind === "agent" || stationKind === "service" ? stationKind : "stand-in";
}

export function waitsForAnswer(kind: VisitKind): boolean {
  return kind === "stand-in" || kind === "service";
}
