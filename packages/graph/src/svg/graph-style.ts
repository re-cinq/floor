// Reads the fonts and the two stylesheets Studio imports, so the standalone SVG carries the same rules.
import { readFile } from "node:fs/promises";

const embeddedFontWeights = [400, 500, 600, 700];
const stylesheetNames = ["../graph-theme.css", "../run-graph.module.css"];

// The name is a variable on purpose: Vite rewrites a literal new URL(name, import.meta.url) into a served asset address.
const assetUrlOf = (name: string) => new URL(name, import.meta.url);

export async function graphStyleText(): Promise<string> {
  const fontFaces = await Promise.all(embeddedFontWeights.map(fontFaceOf));
  const sheets = await Promise.all(stylesheetNames.map((name) => readFile(assetUrlOf(name), "utf8")));

  return [...fontFaces, ...sheets].join("");
}

async function fontFaceOf(weight: number): Promise<string> {
  const font = await readFile(assetUrlOf(`../fonts/ibm-plex-sans-latin-${weight}.woff2`));

  return `@font-face { font-family: "IBM Plex Sans"; font-weight: ${weight}; src: url("data:font/woff2;base64,${font.toString("base64")}"); }\n`;
}
