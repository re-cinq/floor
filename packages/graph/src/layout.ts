// The laid-out drawing a view draws: nodes, edges and the content box.

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

export interface GraphLayout {
  nodes: {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    ports: { edge: string; side: "in" | "out"; x: number; y: number }[];
    titleBox?: Box;
  }[];
  edges: {
    from: string;
    to: string;
    on: string;
    kind: "forward" | "back" | "self";
    d: string;
    mid: { x: number; y: number; vertical: boolean };
    labelBox: Box;
  }[];
  contentBox: { minX: number; minY: number; maxX: number; maxY: number };
}

export type LaidOutNode = GraphLayout["nodes"][number];
export type LaidOutEdge = GraphLayout["edges"][number];

/** The centre of a label box, drawn horizontally. */
export function centreOf({ minX, minY, maxX, maxY }: Box): LaidOutEdge["mid"] {
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, vertical: false };
}
