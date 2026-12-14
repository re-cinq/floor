// Reads the two stylesheets Studio imports, so the standalone SVG carries the same rules.
import { readFile } from "node:fs/promises";

const stylesheetNames = ["../graph-theme.css", "../run-graph.module.css"];

// The name is a variable on purpose: Vite rewrites a literal new URL(name, import.meta.url) into a served asset address.
const stylesheetUrlOf = (name: string) => new URL(name, import.meta.url);

export async function graphStyleText(): Promise<string> {
  const sheets = await Promise.all(stylesheetNames.map((name) => readFile(stylesheetUrlOf(name), "utf8")));

  return sheets.join("");
}
