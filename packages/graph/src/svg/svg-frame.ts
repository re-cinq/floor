// Sizes the outer SVG element of a drawn line from the fitted view and the requested size.
import { enforce } from "../enforce.js";
import type { FittedView } from "../run-graph-geometry.js";
import { aspectBucketOf, widthBucketOf } from "../metro/box-bucket.js";

export type ColorScheme = "light" | "dark";

export interface SvgSize {
  width?: number;
  height?: number;
}

type SizedSvg = { width: number; height?: number } | { width?: undefined; height: number };

export function enforceSvgSize(size: SvgSize): asserts size is SizedSvg {
  enforce(size.width !== undefined || size.height !== undefined, "an SVG needs --width, --height or both");
  enforceAboveZero("width", size.width);
  enforceAboveZero("height", size.height);
}

function enforceAboveZero(side: "width" | "height", pixels: number | undefined): void {
  enforce(pixels === undefined || (pixels > 0 && Number.isFinite(pixels)), `the SVG's ${side} is a number of pixels above 0, and not ${pixels}`);
}

export interface SvgFrame {
  width: number;
  height: number;
  viewBox: string;
}

export function svgFrameOf(view: FittedView, size: SvgSize): SvgFrame {
  enforceSvgSize(size);
  const width = size.width ?? (size.height * view.width) / view.height;
  const height = size.height ?? (width * view.height) / view.width;

  return { width, height, viewBox: view.viewBox };
}

export function layoutOptionsFor(size: SvgSize): { boxWidth?: number; boxAspect?: number } {
  if (size.width === undefined) return {};
  if (size.height === undefined) return { boxWidth: widthBucketOf({ width: size.width }) };

  return { boxAspect: aspectBucketOf({ width: size.width, height: size.height }) };
}
