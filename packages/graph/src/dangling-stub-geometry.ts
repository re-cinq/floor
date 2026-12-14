// Where a dangling stub's end bar and warning sit, shared by the React view and the SVG writer.
import { edgeKeyOfTargetStubId } from "./cards.js";
import type { GraphLayout } from "./layout.js";

type StubNode = GraphLayout["nodes"][number];

const BAR_HALF_LENGTH = 7;
const LABEL_GAP = 8;
const LABEL_DROP = 12;

export const STUB_TEXT = "⚠ nobody starts on it";

export interface StubGeometry {
  stubId: string;
  barX: number;
  barTop: number;
  barBottom: number;
  textX: number;
  textY: number;
  textAnchor: "end" | undefined;
}

/** The warning goes on the side the line does not arrive from. */
export function stubGeometryOf(node: StubNode): StubGeometry {
  const isLeftward = arrivesFromEast(node);

  return {
    stubId: edgeKeyOfTargetStubId(node.id),
    barX: node.x,
    barTop: node.y - BAR_HALF_LENGTH,
    barBottom: node.y + BAR_HALF_LENGTH,
    textX: isLeftward ? node.x - LABEL_GAP : node.x + LABEL_GAP,
    textY: node.y + LABEL_DROP,
    textAnchor: isLeftward ? "end" : undefined,
  };
}

function arrivesFromEast({ x: centreX, ports }: StubNode): boolean {
  return ports.some((port) => port.x > centreX);
}
