// Draws one connector and its label as Studio's GraphEdge and EdgeLabel do for a line with no run and nothing selected.
import type { LaidOutEdge } from "../layout.js";
import type { VisibleEdge } from "../graph-view-model.js";
import { ARROW_MARKER_URL } from "../graph-defs.js";
import { edgeLabelXOf, verticalRotationOf } from "../edge-label-placement.js";
import { edgeKeyOf } from "../metro/edge-key.js";
import { edgePathClassNamesOf, textFillClassName } from "../tone-class-names.js";
import { elementOf, centredTextOf } from "./element-xml.js";

export function edgeSvgOf(edge: LaidOutEdge, model: VisibleEdge | undefined): string {
  const tone = model?.tone ?? "neutral";
  const hit = elementOf("path", { "data-hit": "true", class: "edgeHit", d: edge.d });
  const path = elementOf("path", {
    class: edgePathClassNamesOf(edge.kind, { tone, emphasis: undefined, taken: undefined }).join(" "),
    d: edge.d,
    "marker-end": ARROW_MARKER_URL,
  });

  return elementOf("g", { "data-edge": edgeKeyOf(edge), "data-tone": tone }, hit + path);
}

export function edgeLabelSvgOf(edge: LaidOutEdge, model: VisibleEdge | undefined): string {
  if (!model) return "";
  const labelX = edgeLabelXOf(edge, 0);

  return centredTextOf(
    {
      "data-edge-label": edgeKeyOf(edge),
      class: `edgeLabel ${textFillClassName(model.tone)}`,
      x: labelX,
      y: edge.mid.y,
      transform: verticalRotationOf(edge.mid, labelX),
    },
    model.label,
  );
}
