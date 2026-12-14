// The stylesheet's plain class name of each node family, read by the React view through its CSS module and by the SVG writer as is.
import type { NodeTypeFamily } from "./node-type-family.js";

const FAMILY_CLASS_NAME = {
  agent: "familyAgent",
  service: "familyService",
  person: "familyPerson",
  marker: "familyMarker",
} as const satisfies Record<NodeTypeFamily, string>;

export function familyClassNameOf(family: NodeTypeFamily) {
  return FAMILY_CLASS_NAME[family];
}
