import type { ElkLayout } from "./elk-layout";
import { isExitId } from "./elk-graph";
import DanglingStub from "./DanglingStub";
import ExitDot from "./ExitDot";

export function markerOf(node: ElkLayout["nodes"][number], exit: string) {
  if (isExitId(node.id)) {
    return <ExitDot key={node.id} node={node} exit={exit} />;
  }

  return node.id.endsWith(":stub") ? <DanglingStub key={node.id} node={node} /> : null;
}
