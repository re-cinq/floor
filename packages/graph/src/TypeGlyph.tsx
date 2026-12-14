// The step-type mark in a node's top-left corner and in the legend (run-viz FR4.1h): a shape per family, so type reads without colour too, in the family's colour.
import type { NodeTypeFamily } from "./node-type-family.js";
import { familyClassNameOf } from "./family-class-name.js";
import { glyphPathOf } from "./type-glyph-path.js";
import styles from "./run-graph.module.css";

export const FAMILY_CLASS: Record<NodeTypeFamily, string> = {
  agent: styles[familyClassNameOf("agent")],
  service: styles[familyClassNameOf("service")],
  person: styles[familyClassNameOf("person")],
  marker: styles[familyClassNameOf("marker")],
};

interface TypeGlyphProps {
  family: NodeTypeFamily;
  cx: number;
  cy: number;
}

export default function TypeGlyph({ family, cx, cy }: TypeGlyphProps) {
  return (
    <path
      aria-hidden="true"
      className={`${styles.typeGlyph} ${FAMILY_CLASS[family]}`}
      d={glyphPathOf(family, cx, cy)}
    />
  );
}
