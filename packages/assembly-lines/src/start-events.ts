// A node's start event: `node.<id>.start` unless the line names another, for a node a person or an outside system starts.
import type { LineBody, LineNode } from "@re-cinq/floor-contracts";
import { enforce } from "./refusal.js";

export function startEventName(node: LineNode): string {
  return node.start ?? `node.${node.id}.start`;
}

export function nodeStartedBy(line: LineBody, eventName: string): LineNode | null {
  return line.nodes.find((node) => startEventName(node) === eventName) ?? null;
}

export function sharedStartChecks(line: LineBody): string[] {
  const firstByEvent = new Map<string, string>();

  return line.nodes.flatMap((node) => {
    const event = startEventName(node);
    const first = firstByEvent.get(event) ?? node.id;

    firstByEvent.set(event, first);

    return first === node.id ? [] : [`nodes "${first}" and "${node.id}" both start by "${event}"`];
  });
}

export function requireNode(line: LineBody, nodeId: string): LineNode {
  const node = line.nodes.find((candidate) => candidate.id === nodeId);

  enforce(node, `no node "${nodeId}" in this line`);

  return node;
}
