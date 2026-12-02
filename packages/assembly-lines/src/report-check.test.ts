import { describe, expect, it } from "vitest";
import type { LineBody, Report, StationBody } from "@re-cinq/floor-contracts";
import { checkReport } from "./report-check.js";
import { Refusal } from "./refusal.js";

const publisher: StationBody = { kind: "agent", outcomes: ["success", "failed"], needs: [], produces: [{ name: "notes", kind: "value" }] };

const line: LineBody = {
  entry: "publish",
  exit: "done",
  args: {},
  nodes: [{ id: "publish", station: "publisher" }, { id: "done" }],
  edges: [{ from: "publish", to: "done", on: "success" }],
};

const stationOf = (): StationBody => publisher;

describe("checkReport", () => {
  it("refuses a report from node ghost, which the line does not have", () => {
    expect(() => checkReport({ line, nodeId: "ghost", stationOf, report: { outcome: "success" } })).toThrow(
      new Refusal("node ghost is not in the line"),
    );
  });

  it("refuses a report from marker node done, which names no station", () => {
    expect(() => checkReport({ line, nodeId: "done", stationOf, report: { outcome: "success" } })).toThrow(
      new Refusal("node done names no station, so it takes no report"),
    );
  });

  it("refuses outcome shipped from node publish, whose station publisher has the outcomes success, failed", () => {
    expect(() => checkReport({ line, nodeId: "publish", stationOf, report: { outcome: "shipped" } })).toThrow(
      new Refusal("publish cannot report shipped: its station publisher has the outcomes success, failed"),
    );
  });

  it("refuses produce extra, which station publisher does not declare", () => {
    expect(() =>
      checkReport({ line, nodeId: "publish", stationOf, report: { outcome: "success", produced: { notes: "n", extra: "x" } } }),
    ).toThrow(new Refusal("extra is not an output of station publisher"));
  });

  it.each([
    { name: "accepts outcome success with no produce from node publish", report: { outcome: "success" } },
    { name: "accepts outcome failed with the declared produce notes from node publish", report: { outcome: "failed", produced: { notes: "n" } } },
  ] satisfies { name: string; report: Report }[])("$name", ({ report }) => {
    expect(checkReport({ line, nodeId: "publish", stationOf, report })).toBeUndefined();
  });
});
