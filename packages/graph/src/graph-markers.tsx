import type { GraphLayout } from "./layout.js";
import { isTargetStubId } from "./cards.js";
import DanglingStub from "./DanglingStub.js";

export function markerOf(node: GraphLayout["nodes"][number]) {
  return isTargetStubId(node.id) ? <DanglingStub key={node.id} node={node} /> : null;
}
