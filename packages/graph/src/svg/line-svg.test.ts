// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { codeReviewDefinition, singleReviewDefinition } from "../definition.fixtures";
import type { AssemblyLineDefinition } from "../assembly-line-definition";
import { layoutMetro } from "../metro-layout";
import { aspectBucketOf, widthBucketOf } from "../metro/box-bucket";
import { nodeSizeOf } from "../node-size";
import { lineSvgOf } from "./line-svg";
import { escapeXml } from "./xml-text";

const sourceUrlOf = (relativePath: string) => new URL(relativePath, import.meta.url);

const sourceText = (fileName: string) => readFileSync(sourceUrlOf(`../${fileName}`), "utf8");

const wellFormedProblemOf = (svg: string): string | undefined => {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const problem = parsed.querySelector("parsererror");

  return problem?.textContent ?? undefined;
};

interface Centre {
  centreX: number;
  centreY: number;
}

const svgRootOf = (svg: string): Element => new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;

const fontFacesOf = (css: string): Record<string, string> => {
  const sources: Record<string, string> = {};

  postcss.parse(css).walkAtRules("font-face", (fontFace) => {
    const declarations: Record<string, string> = {};
    fontFace.walkDecls((declaration) => {
      declarations[declaration.prop] = declaration.value;
    });
    if (declarations["font-family"].replace(/["']/g, "") === "IBM Plex Sans") sources[declarations["font-weight"]] = declarations.src;
  });

  return sources;
};

const plexSourceOf = (weight: number): string => {
  const base64 = readFileSync(sourceUrlOf(`../fonts/ibm-plex-sans-latin-${weight}.woff2`)).toString("base64");

  return `url("data:font/woff2;base64,${base64}")`;
};

const viewBoxOf = (root: Element) => {
  const [originX, originY, width, height] = (root.getAttribute("viewBox") ?? "").split(" ").map(Number);

  return { x: originX, y: originY, width, height };
};

const firstDrawnElementOf = (root: Element): Element =>
  [...root.children].find((child) => !["title", "style", "defs"].includes(child.localName)) as Element;

const rectBoundsOf = (element: Element) => ({
  tag: element.localName,
  class: element.getAttribute("class"),
  x: Number(element.getAttribute("x")),
  y: Number(element.getAttribute("y")),
  width: Number(element.getAttribute("width")),
  height: Number(element.getAttribute("height")),
});

type Centres = Record<string, Centre>;

const nodeCentresOf = (svg: string): Centres => {
  const chunks = svg.split('<g class="node ').slice(1);

  return Object.fromEntries(chunks.map((chunk) => [attributesOf(tagMatching(/^[^>]*/, chunk))["data-node"], centreOfChunk(chunk)]));
};

const centreOfChunk = (chunk: string): Centre => {
  const terminalTag = chunk.match(/<circle class="terminalRing"[^>]*>/)?.[0];

  return terminalTag ? terminalCentreOf(terminalTag) : cardCentreOf(tagMatching(/<rect class="box[^>]*>/, chunk));
};

const terminalCentreOf = (tag: string): Centre => {
  const ring = attributesOf(tag);

  return { centreX: Number(ring.cx), centreY: Number(ring.cy) };
};

const cardCentreOf = (tag: string): Centre => {
  const card = attributesOf(tag);

  return { centreX: Number(card.x) + Number(card.width) / 2, centreY: Number(card.y) + Number(card.height) / 2 };
};

const tagMatching = (pattern: RegExp, chunk: string): string => chunk.match(pattern)?.[0] ?? "";

const attributesOf = (tag: string): Record<string, string> =>
  Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

const openingTagOf = (svg: string): string => svg.match(/^<svg [^>]*>/)?.[0] ?? "";

const centresOfLayout = async (options: { boxWidth?: number; boxAspect?: number }): Promise<Centres> => {
  const layout = await layoutMetro(codeReviewDefinition, nodeSizeOf(codeReviewDefinition, undefined), options);

  return Object.fromEntries(layout.nodes.map((node) => [node.id, { centreX: node.x, centreY: node.y }]));
};

describe("lineSvgOf", () => {
  it("draws the nodes where Studio's fit-to-width view of a canvas 600 wide puts them when only width 600 is given", async () => {
    const svg = await lineSvgOf(codeReviewDefinition, { width: 600 });

    expect(nodeCentresOf(svg)).toEqual(await centresOfLayout({ boxWidth: widthBucketOf({ width: 600, height: 400 }) }));
  });

  it("draws the nodes where Studio's view of a canvas 600 wide and 900 high puts them when both width and height are given", async () => {
    const svg = await lineSvgOf(codeReviewDefinition, { width: 600, height: 900 });

    expect(nodeCentresOf(svg)).toEqual(await centresOfLayout({ boxAspect: aspectBucketOf({ width: 600, height: 900 }) }));
  });

  it("tells the width 600 layout from the default layout of the code review line", async () => {
    expect(await centresOfLayout({ boxWidth: widthBucketOf({ width: 600, height: 400 }) })).not.toEqual(await centresOfLayout({}));
  });

  it("tells the 600 by 900 layout from the default layout of the code review line", async () => {
    expect(await centresOfLayout({ boxAspect: aspectBucketOf({ width: 600, height: 900 }) })).not.toEqual(await centresOfLayout({}));
  });

  it("tells the 600 by 900 layout from the width 600 layout of the code review line", async () => {
    const widthLayout = await centresOfLayout({ boxWidth: widthBucketOf({ width: 600, height: 900 }) });

    expect(await centresOfLayout({ boxAspect: aspectBucketOf({ width: 600, height: 900 }) })).not.toEqual(widthLayout);
  });

  it("rejects when neither width nor height is given", async () => {
    await expect(lineSvgOf(singleReviewDefinition, {})).rejects.toThrow(new Error("an SVG needs --width, --height or both"));
  });

  it("escapes the line name in the title", async () => {
    const definition = { ...singleReviewDefinition, name: 'a<b&"c"' };

    const svg = await lineSvgOf(definition, { width: 800 });

    expect(svg.match(/<title [^>]*>([^<]*)<\/title>/)?.[1]).toBe("Assembly line graph: a&lt;b&amp;&quot;c&quot;");
  });

  it("resolves aria-labelledby to the title id as one id when the line name is review loop", async () => {
    const definition = { ...singleReviewDefinition, name: "review loop" };

    const svg = await lineSvgOf(definition, { width: 800 });

    const root = svgRootOf(svg);
    const labelledBy = root.getAttribute("aria-labelledby") ?? "";
    expect({ resolvesToTitle: root.querySelector("title")?.getAttribute("id") === labelledBy, hasWhitespace: /\s/.test(labelledBy) }).toEqual({
      resolvesToTitle: true,
      hasWhitespace: false,
    });
  });

  it("opens with an svg sized 960 by 400 over the minimum view for a line with no nodes and no edges", async () => {
    const emptyLine: AssemblyLineDefinition = { name: "empty", description: "", version: 1, entry: "start", exit: "end", nodes: [], edges: [] };

    const svg = await lineSvgOf(emptyLine, { width: 960 });

    expect(attributesOf(openingTagOf(svg))).toMatchObject({ width: "960", height: "400", viewBox: "-28 -100 480 200" });
  });

  it("centres the drawing in the box with preserveAspectRatio xMidYMid meet when both width 600 and height 900 are given", async () => {
    const svg = await lineSvgOf(singleReviewDefinition, { width: 600, height: 900 });

    expect(attributesOf(openingTagOf(svg))).toMatchObject({ width: "600", height: "900", preserveAspectRatio: "xMidYMid meet" });
  });

  it("carries one style element of font faces, then graph-theme.css, then run-graph.module.css, escaped", async () => {
    const svg = await lineSvgOf(singleReviewDefinition, { width: 800 });

    const styleElements = [...svg.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(([, text]) => text);
    const sheets = escapeXml(sourceText("graph-theme.css") + sourceText("run-graph.module.css"));
    expect({ count: styleElements.length, opensWithFontFace: styleElements[0].startsWith("@font-face"), endsWithSheets: styleElements[0].endsWith(sheets) }).toEqual({
      count: 1,
      opensWithFontFace: true,
      endsWithSheets: true,
    });
  });

  it("embeds IBM Plex Sans weights 400, 500, 600 and 700 as woff2 data URIs of the graph package's font files", async () => {
    const svg = await lineSvgOf(singleReviewDefinition, { width: 800 });

    const styleText = svgRootOf(svg).querySelector("style")?.textContent ?? "";
    expect(fontFacesOf(styleText)).toEqual({ "400": plexSourceOf(400), "500": plexSourceOf(500), "600": plexSourceOf(600), "700": plexSourceOf(700) });
  });

  it("marks the root data-color-scheme dark for the dark form and leaves it off for the default light form", async () => {
    const darkSvg = await lineSvgOf(singleReviewDefinition, { width: 800 }, { colorScheme: "dark" });
    const lightSvg = await lineSvgOf(singleReviewDefinition, { width: 800 });

    const schemes = [darkSvg, lightSvg].map((svg) => svgRootOf(svg).getAttribute("data-color-scheme"));
    expect(schemes).toEqual(["dark", null]);
  });

  it("puts the style element right after the title", async () => {
    const svg = await lineSvgOf(singleReviewDefinition, { width: 800 });

    expect(svg).toMatch(/^<svg [^>]*><title [^>]*>[^<]*<\/title><style>/);
  });

  it("draws a drawingBackground rect covering exactly the viewBox as the first drawn element", async () => {
    const svg = await lineSvgOf(singleReviewDefinition, { width: 800 });

    const root = svgRootOf(svg);

    expect(rectBoundsOf(firstDrawnElementOf(root))).toEqual({ tag: "rect", class: "drawingBackground", ...viewBoxOf(root) });
  });

  it("writes well-formed XML when a station id holds <, & and a double quote", async () => {
    const definition = lineWithStationId('a<b&"c"');

    const svg = await lineSvgOf(definition, { width: 800 });

    expect(wellFormedProblemOf(svg)).toBeUndefined();
  });

  it("escapes a station id holding <, & and a double quote in data-node", async () => {
    const definition = lineWithStationId('a<b&"c"');

    const svg = await lineSvgOf(definition, { width: 800 });

    expect(svg).toContain('data-node="a&lt;b&amp;&quot;c&quot;"');
  });

  it("writes well-formed XML when the outcome of an edge holds < and &", async () => {
    const svg = await lineSvgOf(lineWithOutcome("a<b&c"), { width: 800 });

    expect(wellFormedProblemOf(svg)).toBeUndefined();
  });

  it("escapes the label text of an edge whose outcome holds < and &", async () => {
    const svg = await lineSvgOf(lineWithOutcome("a<b&c"), { width: 800 });

    expect(svg).toMatch(/<text data-edge-label="[^"]*" [^>]*>a&lt;b&amp;c<\/text>/);
  });

  it("escapes the label text of an edge whose outcome holds > as a&gt;b and stays well-formed", async () => {
    const svg = await lineSvgOf(lineWithOutcome("a>b"), { width: 800 });

    expect({ labelText: svg.match(/<text data-edge-label="[^"]*" [^>]*>([^<]*)<\/text>/)?.[1], problem: wellFormedProblemOf(svg) }).toEqual({
      labelText: "a&gt;b",
      problem: undefined,
    });
  });

  it("rejects with the layout's own message when a line of 12 stations each wired to all the others has no room for a label", async () => {
    const stationIds = [...Array(12).keys()].map((index) => `n${index}`);
    const crowdedLine: AssemblyLineDefinition = {
      name: "crowded",
      description: "",
      version: 1,
      entry: "n0",
      exit: "n1",
      nodes: stationIds.map((id) => ({ id, type: "agent" })),
      edges: stationIds.flatMap((from, fromIndex) =>
        stationIds.filter((to) => to !== from).map((to, toIndex) => ({ from, to, on: `o${fromIndex}_${toIndex}` })),
      ),
    };

    await expect(lineSvgOf(crowdedLine, { width: 800 })).rejects.toThrow(new Error("Line n0|n2|o0_1 has no room for its label"));
  }, 60000);
});

function lineWithStationId(stationId: string): AssemblyLineDefinition {
  return {
    ...singleReviewDefinition,
    entry: stationId,
    nodes: [{ id: stationId, type: "agent" }, { id: "done", type: "marker" }],
    edges: singleReviewDefinition.edges.map((edge) => ({ ...edge, from: stationId })),
  };
}

function lineWithOutcome(outcome: string): AssemblyLineDefinition {
  return { ...singleReviewDefinition, edges: [{ from: "review", to: "done", on: outcome }] };
}
