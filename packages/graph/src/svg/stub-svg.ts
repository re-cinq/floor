// Draws one dangling stub as Studio's DanglingStub does.
import type { LaidOutNode } from "../layout.js";
import { STUB_TEXT, stubGeometryOf } from "../dangling-stub-geometry.js";
import { elementOf } from "./element-xml.js";
import { escapeXml } from "./xml-text.js";

export function stubSvgOf(node: LaidOutNode): string {
  const { stubId, barX, barTop, barBottom, textX, textY, textAnchor } = stubGeometryOf(node);
  const endBar = elementOf("line", { class: "stubBar", x1: barX, x2: barX, y1: barTop, y2: barBottom });
  const text = elementOf("text", { class: "stubText", x: textX, y: textY, "text-anchor": textAnchor }, escapeXml(STUB_TEXT));

  return elementOf("g", { "data-stub": stubId }, endBar + text);
}
