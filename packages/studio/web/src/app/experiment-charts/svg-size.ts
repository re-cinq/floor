import type { CSSProperties } from "react";

/** Props that draw an svg at its natural size, shrinking only when the page is narrower. */
export function naturalSize(width: number, height: number): { viewBox: string; width: number; height: number; style: CSSProperties } {
  return { viewBox: `0 0 ${width} ${height}`, width, height, style: { maxWidth: "100%", height: "auto" } };
}
