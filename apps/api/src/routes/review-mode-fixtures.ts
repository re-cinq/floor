// A review station whose review_mode value is limited to an enum, for the tests of the sink path that checks it.
import type { LineBody, StationBody } from "@floor/store";

export const REVIEW_MODE_LINE: LineBody = { entry: "review", exit: "done", args: {}, nodes: [{ id: "review", station: "review" }, { id: "done" }], edges: [{ from: "review", to: "done", on: "success" }] };

export const REVIEW_MODE_STATION: StationBody = {
  kind: "agent",
  agentDefinition: "reviewer",
  outcomes: ["success"],
  needs: [],
  produces: [{ name: "review_mode", kind: "value", enum: ["links_only", "whole_diff"] }],
};
