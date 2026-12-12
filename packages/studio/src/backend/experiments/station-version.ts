import { createHash } from "node:crypto";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { CollectionView, NodeView } from "../../view.js";

const VERSION_LENGTH = 12;

/** The first 12 hex of the sha256 of the sorted-key JSON of what the node runs: its settings, prompt, extra, needs, produces and outcomes. */
export function stationVersionOf(collection: CollectionView, line: string, station: string): string {
  const node = nodeOf(collection, line, station);

  return createHash("sha256").update(JSON.stringify(sorted(heldBy(node)))).digest("hex").slice(0, VERSION_LENGTH);
}

function heldBy(node: NodeView): Record<string, unknown> {
  return {
    settings: node.agent?.settings,
    prompt: node.agent?.prompt,
    extra: node.extra?.text,
    needs: node.needs.map(withoutKey("coverage")),
    produces: node.produces.map(withoutKey("readBy")),
    outcomes: node.outcomes,
  };
}

function withoutKey(dropped: string): (entry: object) => object {
  return (entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => key !== dropped));
}

function nodeOf(collection: CollectionView, line: string, station: string): NodeView {
  const nodes = collection.lines.flatMap((each) => (each.id === line ? each.nodes : []));
  const node = nodes.find(({ id }) => id === station);

  enforce(node, `line ${line} has no node ${station}`);

  return node;
}

/** The value with the keys of every object in it in sorted order, so equal values print equally. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== "object" || value === null) return value;

  return Object.fromEntries(Object.entries(value).sort(([first], [second]) => first.localeCompare(second)).map(([key, each]) => [key, sorted(each)]));
}
