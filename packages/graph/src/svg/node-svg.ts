// Draws one node of the line as Studio's GraphNode does for a line with no run and nothing selected or hovered.
import type { LaidOutNode } from "../layout.js";
import type { ConnectorTone, VisibleNode } from "../graph-view-model.js";
import { badgeClassNameOf } from "../badge-class-name.js";
import { familyClassNameOf } from "../family-class-name.js";
import { badgesOf } from "../node-badges.js";
import { nodeAriaLabel } from "../node-aria-label.js";
import { PILL_HEIGHT, pillTextYOf, pillTopOf, placeBadges } from "../node-badge-placement.js";
import {
  BOX_RADIUS,
  GLYPH_INSET,
  PORT_RADIUS,
  TERMINAL_CORE_RADIUS,
  TERMINAL_RING_RADIUS,
  boxOf,
  cardSubtitleYOf,
  cardTitleYOf,
  terminalTitleYOf,
} from "../node-geometry.js";
import { typeFamilyOf, type NodeTypeFamily } from "../node-type-family.js";
import { nodeTitle } from "../node-tooltip.js";
import { UNREACHABLE_SUBTITLE, subtitleOf } from "../station-subtitle.js";
import { portFillClassName, portToneOf } from "../tone-class-names.js";
import { glyphPathOf } from "../type-glyph-path.js";
import { elementOf, centredTextOf } from "./element-xml.js";
import { escapeXml } from "./xml-text.js";

export interface NodeSvgInput {
  node: LaidOutNode;
  model: VisibleNode;
  isTerminal: boolean;
  isUnreachable: boolean;
  toneByEdge: ReadonlyMap<string, ConnectorTone>;
}

export function nodeSvgOf(input: NodeSvgInput): string {
  const { node, model, isTerminal, isUnreachable, toneByEdge } = input;
  const family = typeFamilyOf(model.type);
  const shape = family === "marker" ? "terminal" : "card";
  const body = shape === "terminal" ? terminalBodyOf(node) : cardBodyOf(input, family);
  const attributes = {
    class: `node ${familyClassNameOf(family)}`,
    "data-node": node.id,
    "data-family": family,
    "data-shape": shape,
    "data-unreachable": isUnreachable ? "true" : undefined,
    "aria-label": nodeAriaLabel({ node: model, isTerminal, isUnreachable }),
  };

  return elementOf("g", attributes, body + badgesSvgOf(model, node) + portsSvgOf(node, toneByEdge));
}

function cardBodyOf({ node, isUnreachable }: NodeSvgInput, family: NodeTypeFamily): string {
  const { top, leftEdge, width } = boxOf(node, node.height);
  const box = elementOf("rect", {
    class: isUnreachable ? "box boxUnreachable" : "box",
    x: leftEdge,
    y: top,
    width,
    height: node.height,
    rx: BOX_RADIUS,
  });
  const glyph = elementOf("path", {
    "aria-hidden": "true",
    class: `typeGlyph ${familyClassNameOf(family)}`,
    d: glyphPathOf(family, leftEdge + GLYPH_INSET, top + GLYPH_INSET),
  });
  const title = centredTextOf({ class: "nodeId", x: node.x, y: cardTitleYOf(node.y) }, nodeTitle(node.id));
  const subtitle = centredTextOf(
    { class: isUnreachable ? "nodeUnreachable" : "nodeKind", x: node.x, y: cardSubtitleYOf(node.y) },
    isUnreachable ? UNREACHABLE_SUBTITLE : subtitleOf(family),
  );

  return box + glyph + title + subtitle;
}

function terminalBodyOf(node: LaidOutNode): string {
  return (
    elementOf("circle", { class: "terminalRing", cx: node.x, cy: node.y, r: TERMINAL_RING_RADIUS }) +
    elementOf("circle", { class: "terminalCore", cx: node.x, cy: node.y, r: TERMINAL_CORE_RADIUS }) +
    centredTextOf({ class: "nodeId", x: node.x, y: terminalTitleYOf(node) }, nodeTitle(node.id))
  );
}

function badgesSvgOf(model: VisibleNode, node: LaidOutNode): string {
  const { top } = boxOf(node, node.height);

  return placeBadges(badgesOf(model), node.x + node.width / 2)
    .map(({ badge, left, width }) =>
      elementOf(
        "g",
        { "data-badge": badge.kind, class: `badge ${badgeClassNameOf(badge.kind)}` },
        elementOf("title", {}, escapeXml(badge.description)) +
          elementOf("rect", { x: left, y: pillTopOf(top), width, height: PILL_HEIGHT, rx: PILL_HEIGHT / 2 }) +
          centredTextOf({ x: left + width / 2, y: pillTextYOf(top) }, badge.label),
      ),
    )
    .join("");
}

function portsSvgOf(node: LaidOutNode, toneByEdge: ReadonlyMap<string, ConnectorTone>): string {
  const circles = node.ports.map((port) => {
    const tone = portToneOf(port, toneByEdge);

    return elementOf("circle", {
      "data-port": `${port.edge}:${port.side}`,
      "data-tone": tone,
      class: portFillClassName(tone),
      cx: port.x,
      cy: port.y,
      r: PORT_RADIUS,
    });
  });

  return circles.join("");
}
