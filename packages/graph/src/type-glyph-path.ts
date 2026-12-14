// The outline of the step-type mark per family, drawn around its centre at scale 1 for a 10px glyph.
import type { NodeTypeFamily } from "./node-type-family.js";

const GLYPH_PATH: Record<NodeTypeFamily, (cx: number, cy: number) => string> = {
  // A four-point spark: the work is a model's.
  agent: (cx, cy) =>
    `M ${cx} ${cy - 5} Q ${cx} ${cy} ${cx + 5} ${cy} Q ${cx} ${cy} ${cx} ${cy + 5} Q ${cx} ${cy} ${cx - 5} ${cy} Q ${cx} ${cy} ${cx} ${cy - 5} Z`,
  // A square: a machine step.
  service: (cx, cy) =>
    `M ${cx - 4} ${cy - 4} L ${cx + 4} ${cy - 4} L ${cx + 4} ${cy + 4} L ${cx - 4} ${cy + 4} Z`,
  // A head and shoulders: it waits on a person.
  person: (cx, cy) =>
    `M ${cx - 2.5} ${cy - 2.5} A 2.5 2.5 0 1 1 ${cx + 2.5} ${cy - 2.5} A 2.5 2.5 0 1 1 ${cx - 2.5} ${cy - 2.5} Z M ${cx - 5} ${cy + 5} Q ${cx} ${cy - 1} ${cx + 5} ${cy + 5} Z`,
  // A diamond: a point in the line with no work of its own.
  marker: (cx, cy) =>
    `M ${cx} ${cy - 5} L ${cx + 5} ${cy} L ${cx} ${cy + 5} L ${cx - 5} ${cy} Z`,
};

export function glyphPathOf(family: NodeTypeFamily, cx: number, cy: number): string {
  return GLYPH_PATH[family](cx, cy);
}
