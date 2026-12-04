import type { GraphLayout } from "./layout";
import DanglingStub from "./DanglingStub";

export function markerOf(node: GraphLayout["nodes"][number]) {
  return node.id.endsWith(":stub") ? <DanglingStub key={node.id} node={node} /> : null;
}
