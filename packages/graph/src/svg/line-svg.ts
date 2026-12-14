// Draws an assembly line as a standalone SVG string, as Studio's graph view draws it.
import type { AssemblyLineDefinition } from "../assembly-line-definition.js";
import type { LaidOutEdge } from "../layout.js";
import { isTargetStubId } from "../cards.js";
import { layoutMetro } from "../metro-layout.js";
import { deriveVisibleGraph } from "../graph-view-model.js";
import { reachabilityOf } from "../metro/reachability.js";
import { drawingOf } from "../run-graph-drawing.js";
import type { FittedView } from "../run-graph-geometry.js";
import { nodeSizeOf } from "../node-size.js";
import { enforceSvgSize, layoutOptionsFor, svgFrameOf, type ColorScheme, type SvgSize } from "./svg-frame.js";
import { elementOf } from "./element-xml.js";
import { nodeSvgOf } from "./node-svg.js";
import { stubSvgOf } from "./stub-svg.js";
import { defsSvgOf } from "./defs-svg.js";
import { edgeLabelSvgOf, edgeSvgOf } from "./edge-svg.js";
import { edgeKeyOf } from "../metro/edge-key.js";
import { escapeXml } from "./xml-text.js";
import { graphStyleText } from "./graph-style.js";

export async function lineSvgOf(definition: AssemblyLineDefinition, size: SvgSize, options: { colorScheme?: ColorScheme } = {}): Promise<string> {
  enforceSvgSize(size);
  const layout = await layoutMetro(definition, nodeSizeOf(definition, undefined), layoutOptionsFor(size));
  const drawing = drawingOf(layout, deriveVisibleGraph(definition), definition.name, new Set());
  const { unreachable } = reachabilityOf(definition);
  const modelOf = (edge: LaidOutEdge) => drawing.edgeByKey.get(edgeKeyOf(edge));
  const titleId = titleIdOf(definition.name);
  const { width, height, viewBox } = svgFrameOf(drawing.view, size);

  const edges = layout.edges.map((edge) => edgeSvgOf(edge, modelOf(edge)));
  const nodes = layout.nodes.flatMap((node) => {
    if (isTargetStubId(node.id)) return [stubSvgOf(node)];
    const model = drawing.nodeById.get(node.id);
    const isTerminal = !drawing.nodesWithOutgoing.has(node.id);

    return model ? [nodeSvgOf({ node, model, isTerminal, isUnreachable: unreachable.has(node.id), toneByEdge: drawing.toneByEdge })] : [];
  });
  const labels = layout.edges.map((edge) => edgeLabelSvgOf(edge, modelOf(edge)));
  const title = elementOf("title", { id: titleId }, escapeXml(`Assembly line graph: ${definition.name}`));
  const style = elementOf("style", {}, escapeXml(await graphStyleText()));
  const rootAttributes = { xmlns: "http://www.w3.org/2000/svg", class: "svg", role: "img", "data-color-scheme": options.colorScheme === "dark" ? "dark" : undefined, "aria-labelledby": titleId, width, height, viewBox, preserveAspectRatio: "xMidYMid meet" };

  return elementOf("svg", rootAttributes, [title, style, defsSvgOf(), backgroundSvgOf(drawing.view), ...edges, ...nodes, ...labels].join(""));
}

function backgroundSvgOf(view: FittedView): string {
  return elementOf("rect", { class: "drawingBackground", x: view.originX, y: view.originY, width: view.width, height: view.height });
}

function titleIdOf(lineName: string): string {
  return `floor-line-${lineName.replace(/\s+/g, "-")}-title`;
}
