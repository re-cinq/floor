import type { LineView } from "@protocol";

export function serviceStationsOf(line: LineView): string[] {
  const names = line.nodes.flatMap((node) => (node.kind === "service" && node.station ? [node.station] : []));

  return [...new Set(names)];
}
