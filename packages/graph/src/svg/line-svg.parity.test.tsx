// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import type { AssemblyLineDefinition } from "../assembly-line-definition";
import RunGraphView from "../RunGraphView";
import { codeReviewDefinition, featurePlanningDefinition, singleReviewDefinition } from "../definition.fixtures";
import { markerLine } from "../metro/line.fixtures";
import { renderGraph } from "../run-graph.test-helpers";
import { lineSvgOf } from "./line-svg";

const INTERACTION_ATTRIBUTES = ["role", "tabindex", "aria-pressed", "aria-describedby", "style"];

const HEIGHT_ONLY_SIZE = { height: 600 };

interface ElementTree {
  tag: string;
  attributes: Record<string, string>;
  text: string;
  children: ElementTree[];
}

function cardsOf(root: ParentNode) {
  return [...root.querySelectorAll('[data-node][data-shape="card"]')].map((node) => {
    const rect = node.querySelector("rect") as Element;
    const geometry = Object.fromEntries(["x", "y", "width", "height", "rx"].map((name) => [name, rect.getAttribute(name)]));
    const classes = (rect.getAttribute("class") ?? "").split(/\s+/).filter(Boolean).map(plainClassName);

    return { id: node.getAttribute("data-node"), rect: { ...geometry, classes } };
  });
}

function nodeTreesOf(root: ParentNode): Record<string, ElementTree> {
  return keyedTreesOf(root, "data-node");
}

function chromeOf(root: ParentNode) {
  const defs = root.querySelector("defs") as Element;

  return { defs: treeOf(defs), edges: keyedTreesOf(root, "data-edge"), labels: keyedTreesOf(root, "data-edge-label") };
}

function keyedTreesOf(root: ParentNode, attribute: string): Record<string, ElementTree> {
  return Object.fromEntries([...root.querySelectorAll(`[${attribute}]`)].map((element) => [element.getAttribute(attribute) as string, treeOf(element)]));
}

function treeOf(element: Element): ElementTree {
  const attributes = [...element.attributes]
    .filter(({ name }) => !INTERACTION_ATTRIBUTES.includes(name))
    .map(({ name, value }): [string, string] => [name, name === "class" ? value.split(/\s+/).filter(Boolean).map(plainClassName).join(" ") : value])
    .sort(([left], [right]) => left.localeCompare(right));
  const text = [...element.childNodes].filter((child) => child.nodeType === 3).map((child) => child.textContent ?? "").join("").trim();

  return { tag: element.tagName, attributes: Object.fromEntries(attributes), text, children: [...element.children].map(treeOf) };
}

function plainClassName(hashed: string): string {
  return hashed.replace(/^_/, "").replace(/_[A-Za-z0-9-]{5,}$/, "");
}

async function drawnByWriterOf(definition: AssemblyLineDefinition): Promise<Document> {
  const svg = await lineSvgOf(definition, HEIGHT_ONLY_SIZE);

  return new DOMParser().parseFromString(svg, "image/svg+xml");
}

function rootClassesOf(root: ParentNode): string[] {
  const svg = root.querySelector("svg:has(> title)") as Element;

  const { class: classNames = "" } = treeOf(svg).attributes;

  return classNames.split(" ").filter(Boolean);
}

function accessibleNameOf(root: ParentNode) {
  const svg = root.querySelector("svg:has(> title)") as Element;
  const title = svg.querySelector(":scope > title") as Element;

  const labelledBy = svg.getAttribute("aria-labelledby");

  return {
    role: svg.getAttribute("role"),
    labelledByTitle: labelledBy !== null && labelledBy === title.getAttribute("id"),
    title: title.textContent,
  };
}

describe("lineSvgOf parity with RunGraphView", () => {
  it("gives the root svg of single-review the same classes", async () => {
    const { container } = await renderGraph(<RunGraphView definition={singleReviewDefinition} />);

    expect(rootClassesOf(await drawnByWriterOf(singleReviewDefinition))).toEqual(rootClassesOf(container));
  });

  it("draws each station card rect of single-review with the same geometry and classes", async () => {
    const { container } = await renderGraph(<RunGraphView definition={singleReviewDefinition} />);

    expect(cardsOf(await drawnByWriterOf(singleReviewDefinition))).toEqual(cardsOf(container));
  });

  it.each([codeReviewDefinition, featurePlanningDefinition])("draws every node group of $name with the same subtree", async (definition) => {
    const { container } = await renderGraph(<RunGraphView definition={definition} />);

    expect(nodeTreesOf(await drawnByWriterOf(definition))).toEqual(nodeTreesOf(container));
  });

  it.each([codeReviewDefinition, featurePlanningDefinition])("draws the defs, every edge and every edge label of $name with the same subtree", async (definition) => {
    const { container } = await renderGraph(<RunGraphView definition={definition} />);

    expect(chromeOf(await drawnByWriterOf(definition))).toEqual(chromeOf(container));
  });

  it("draws the triage|escalation|escalated stub of a line with an undeclared escalation node with the same subtree", async () => {
    const definition = markerLine({
      kind: "agent",
      entry: "triage",
      nodeIds: ["triage", "done"],
      edges: [
        ["triage", "done", "success"],
        ["triage", "escalation", "escalated"],
      ],
    });
    const { container } = await renderGraph(<RunGraphView definition={definition} />);

    expect(keyedTreesOf(await drawnByWriterOf(definition), "data-stub")).toEqual(keyedTreesOf(container, "data-stub"));
  });

  it("draws the unreachable archive station with the same subtree", async () => {
    const definition = markerLine({ kind: "agent", entry: "a", nodeIds: ["a", "archive", "done"], edges: [["a", "done", "success"]] });
    const { container } = await renderGraph(<RunGraphView definition={definition} />);

    expect(nodeTreesOf(await drawnByWriterOf(definition))).toEqual(nodeTreesOf(container));
  });

  it("draws the ghost|done|failed line whose source ghost is undeclared with the same nodes, edges and labels", async () => {
    const definition = markerLine({
      kind: "agent",
      entry: "a",
      nodeIds: ["a", "done"],
      edges: [
        ["a", "done", "success"],
        ["ghost", "done", "failed"],
      ],
    });
    const { container } = await renderGraph(<RunGraphView definition={definition} />);
    const drawn = await drawnByWriterOf(definition);

    expect({ nodes: nodeTreesOf(drawn), ...chromeOf(drawn) }).toEqual({ nodes: nodeTreesOf(container), ...chromeOf(container) });
  });

  it("draws a station with an outside start and a station with a problem with the same subtree", async () => {
    const startedLine = markerLine({ kind: "agent", entry: "a", nodeIds: ["a", "b", "done"], edges: [["a", "b", "success"], ["b", "done", "success"]], outsideStarts: { b: "pr.opened" } });
    const definition = { ...startedLine, nodes: startedLine.nodes.map((node) => (node.id === "a" ? { ...node, hasProblem: true } : node)) };
    const { container } = await renderGraph(<RunGraphView definition={definition} />);

    expect(nodeTreesOf(await drawnByWriterOf(definition))).toEqual(nodeTreesOf(container));
  });

  it("names the root svg of single-review as one image by its title", async () => {
    const { container } = await renderGraph(<RunGraphView definition={singleReviewDefinition} />);

    expect(accessibleNameOf(await drawnByWriterOf(singleReviewDefinition))).toEqual(accessibleNameOf(container));
  });
});
