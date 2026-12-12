import { createHash } from "node:crypto";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { CollectionView, NodeView } from "../../view.js";

const VERSION_LENGTH = 12;

/** The value with the keys of every object in it in sorted order, so equal values print equally. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== "object" || value === null) return value;

  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, each]) => [key, sorted(each)]));
}

function nodeOf(collection: CollectionView, line: string, station: string): NodeView {
  const node = collection.lines.find(({ id }) => id === line)?.nodes.find(({ id }) => id === station);

  enforce(node, `line ${line} has no node ${station}`);

  return node;
}

/** The first 12 hex of the sha256 of the sorted-key JSON of what the node runs: its settings, prompt, extra, needs, produces and outcomes. */
export function stationVersionOf(collection: CollectionView, line: string, station: string): string {
  const node = nodeOf(collection, line, station);
  const held = {
    settings: node.agent?.settings ?? null,
    prompt: node.agent?.prompt ?? null,
    extra: node.extra?.text ?? null,
    needs: node.needs.map(({ coverage: _coverage, ...need }) => need),
    produces: node.produces.map(({ readBy: _readBy, ...produce }) => produce),
    outcomes: node.outcomes,
  };

  return createHash("sha256").update(JSON.stringify(sorted(held))).digest("hex").slice(0, VERSION_LENGTH);
}
