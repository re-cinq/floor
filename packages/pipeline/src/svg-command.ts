// The `svg` command: draws an assembly line file as the SVG Studio's graph view shows.
import { readFile, writeFile } from "node:fs/promises";
import { lineSvgOf, type ColorScheme } from "@re-cinq/floor-graph/svg";
import { messageOf, type CommandOutput } from "./command-output.js";
import { readPipelineFile } from "./file.js";
import { lineDefinitionOf } from "./line-definition.js";
import type { SvgCommand } from "./svg-command-given.js";

interface CompleteCall {
  yamlPath: string;
  out: string;
  width?: number;
  height?: number;
  colorScheme: ColorScheme;
}

/** The `svg` command: the exit code is 0 drawn, 1 when the file cannot be read, 2 when the call is wrong. */
export async function svgCommand(given: SvgCommand, usage: string, output: CommandOutput): Promise<number> {
  const call = completeCall(given);

  if (!call) {
    output.err(usage);

    return 2;
  }

  try {
    const text = await readFile(call.yamlPath, "utf8");

    await writeFile(call.out, await drawnLineOf(text, call));
    output.out(`wrote ${call.out}`);
  } catch (error) {
    output.err(messageOf(error));

    return 1;
  }

  return 0;
}

/** A call is complete with exactly one yaml path, --out, and at least one of --width and --height. */
function completeCall(given: SvgCommand): CompleteCall | undefined {
  const { yamlPaths, out, width, height, colorScheme } = given;
  const hasSize = width !== undefined || height !== undefined;

  return yamlPaths.length === 1 && out && hasSize ? { yamlPath: yamlPaths[0], out, width, height, colorScheme } : undefined;
}

async function drawnLineOf(text: string, call: Pick<CompleteCall, "width" | "height" | "colorScheme">): Promise<string> {
  return lineSvgOf(lineDefinitionOf(readPipelineFile(text)), call, { colorScheme: call.colorScheme });
}
