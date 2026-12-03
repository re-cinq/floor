import { describe, it, expect } from "vitest";
import { serviceStationsOf } from "./service-stations-of";
import type { LineView, NodeView } from "@protocol";

const nodeOf = (fields: Pick<NodeView, "id" | "station" | "kind">): NodeView => ({ ...fields, outcomes: [], needs: [], produces: [], events: { startedBy: [], answeredBy: [], raises: [] } });
const lineOf = (nodes: NodeView[]): LineView => ({ id: "flow", file: "flow/assembly-line.yaml", entry: nodes[0].id, exit: nodes[0].id, args: {}, nodes, edges: [], problems: [] });

describe("serviceStationsOf", () => {
  it("returns builder once for two builder nodes, skipping the agent node and a service node with no station", () => {
    const line = lineOf([nodeOf({ id: "build", station: "builder", kind: "service" }), nodeOf({ id: "review", station: "reviewer", kind: "agent" }), nodeOf({ id: "rebuild", station: "builder", kind: "service" }), nodeOf({ id: "orphan", kind: "service" })]);

    expect(serviceStationsOf(line)).toEqual(["builder"]);
  });
});
