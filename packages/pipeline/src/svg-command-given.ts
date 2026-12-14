// Pure: the svg command as it was told, out of the positionals and flags parseArgs read.
import type { ColorScheme } from "@re-cinq/floor-graph/svg";
import { enforce } from "./collection/enforce.js";

type SvgFlags = Partial<Record<"out" | "width" | "height" | "color-scheme", string>>;

export interface SvgCommand {
  yamlPaths: string[];
  out?: string;
  width?: number;
  height?: number;
  colorScheme: ColorScheme;
}

export function svgCommandGiven(positionals: readonly string[], values: SvgFlags): SvgCommand {
  sizeFlagGiven("width", values.width);
  sizeFlagGiven("height", values.height);

  return {
    yamlPaths: positionals.slice(1),
    out: values.out,
    width: values.width === undefined ? undefined : Number(values.width),
    height: values.height === undefined ? undefined : Number(values.height),
    colorScheme: colorSchemeGiven(values["color-scheme"]),
  };
}

function sizeFlagGiven(name: "width" | "height", value: string | undefined): void {
  const pixels = Number(value);
  const isPositiveNumber = Number.isFinite(pixels) && pixels > 0;

  enforce(value === undefined || isPositiveNumber, `--${name} is a number of pixels above 0, and not "${value}"`);
}

function colorSchemeGiven(value: string | undefined = "light"): ColorScheme {
  enforce(value === "light" || value === "dark", `--color-scheme is light or dark, and not "${value}"`);

  return value;
}
