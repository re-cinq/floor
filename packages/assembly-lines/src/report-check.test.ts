import { describe, expect, it } from "vitest";
import type { LineBody, Report, StationBody } from "@re-cinq/floor-contracts";
import { checkReport, enumValueRefusalOf, reportRefusalOf } from "./report-check.js";
import { Refusal } from "./refusal.js";

const publisher: StationBody = { kind: "agent", outcomes: ["success", "failed"], needs: [], produces: [{ name: "notes", kind: "value" }] };

const line: LineBody = {
  entry: "publish",
  exit: "done",
  args: {},
  nodes: [{ id: "publish", station: "publisher" }, { id: "done" }],
  edges: [{ from: "publish", to: "done", on: "success" }],
};

const reviewer: StationBody = {
  kind: "agent",
  outcomes: ["links_only", "whole_diff"],
  needs: [],
  produces: [{ name: "review_mode", kind: "value", enum: ["links_only", "whole_diff"] }],
};
const reviewLine: LineBody = {
  entry: "review",
  exit: "done",
  args: {},
  nodes: [{ id: "review", station: "reviewer" }, { id: "done" }],
  edges: [{ from: "review", to: "done", on: "links_only" }],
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

  it("takes outcome failed from node review, whose station reviewer lists only links_only and whole_diff", () => {
    expect(reportRefusalOf({ line: reviewLine, nodeId: "review", stationOf: () => reviewer, report: { outcome: "failed" } })).toBeUndefined();
  });

  it.each([
    { nodeId: "done", report: { outcome: "failed" }, reason: "node done names no station, so it takes no report" },
    { nodeId: "review", report: { outcome: "failed", produced: { extra: "x" } }, reason: "extra is not an output of station reviewer" },
  ])("refuses outcome failed from node $nodeId with the reason '$reason'", ({ nodeId, report, reason }) => {
    expect(reportRefusalOf({ line: reviewLine, nodeId, stationOf: () => reviewer, report })).toBe(reason);
  });

  it("refuses produce extra, which station publisher does not declare", () => {
    expect(() =>
      checkReport({ line, nodeId: "publish", stationOf, report: { outcome: "success", produced: { notes: "n", extra: "x" } } }),
    ).toThrow(new Refusal("extra is not an output of station publisher"));
  });

  it("refuses value full for produce review_mode, which station reviewer limits to links_only, whole_diff", () => {
    expect(() =>
      checkReport({ line: reviewLine, nodeId: "review", stationOf: () => reviewer, report: { outcome: "links_only", produced: { review_mode: "full" } } }),
    ).toThrow(new Refusal("review_mode cannot be full: station reviewer allows links_only, whole_diff"));
  });

  it("accepts file produce test_evidence carrying hash 3f2a9c, though its enum lists only passed", () => {
    const fileReviewer: StationBody = { ...reviewer, produces: [{ name: "test_evidence", kind: "file", enum: ["passed"] }] };

    expect(
      checkReport({ line: reviewLine, nodeId: "review", stationOf: () => fileReviewer, report: { outcome: "links_only", produced: { test_evidence: "3f2a9c" } } }),
    ).toBeUndefined();
  });

  it.each([
    { name: "accepts outcome success with no produce from node publish", report: { outcome: "success" } },
    { name: "accepts outcome failed with the declared produce notes from node publish", report: { outcome: "failed", produced: { notes: "n" } } },
  ] satisfies { name: string; report: Report }[])("$name", ({ report }) => {
    expect(checkReport({ line, nodeId: "publish", stationOf, report })).toBeUndefined();
  });

  const reviewCheck = (report: Report) => checkReport({ line: reviewLine, nodeId: "review", stationOf: () => reviewer, report });

  it("accepts value links_only for produce review_mode", () => {
    expect(reviewCheck({ outcome: "links_only", produced: { review_mode: "links_only" } })).toBeUndefined();
  });

  it.each([
    { value: "", reason: "review_mode cannot be : station reviewer allows links_only, whole_diff" },
    { value: "Links_Only", reason: "review_mode cannot be Links_Only: station reviewer allows links_only, whole_diff" },
  ])("refuses value '$value' for produce review_mode, which is not in its enum", ({ value, reason }) => {
    expect(() => reviewCheck({ outcome: "links_only", produced: { review_mode: value } })).toThrow(new Refusal(reason));
  });

  it.each([
    { name: "an empty produced", report: { outcome: "links_only", produced: {} } },
    { name: "no produced key", report: { outcome: "links_only" } },
  ] satisfies { name: string; report: Report }[])("accepts a report leaving review_mode out with $name", ({ report }) => {
    expect(reviewCheck(report)).toBeUndefined();
  });

  it("refuses undeclared produce notes before value full for review_mode", () => {
    expect(() => reviewCheck({ outcome: "links_only", produced: { review_mode: "full", notes: "x" } })).toThrow(
      new Refusal("notes is not an output of station reviewer"),
    );
  });

  it("accepts value full for produce summary, which has no enum", () => {
    const summarizer: StationBody = { ...reviewer, produces: [...reviewer.produces, { name: "summary", kind: "value" }] };

    expect(
      checkReport({ line: reviewLine, nodeId: "review", stationOf: () => summarizer, report: { outcome: "links_only", produced: { summary: "full" } } }),
    ).toBeUndefined();
  });
});

describe("enumValueRefusalOf", () => {
  it("returns the sentence for value full of produce review_mode", () => {
    expect(enumValueRefusalOf("reviewer", reviewer, { review_mode: "full" })).toBe(
      "review_mode cannot be full: station reviewer allows links_only, whole_diff",
    );
  });

  it("returns undefined when no produced values are given", () => {
    expect(enumValueRefusalOf("reviewer", reviewer)).toBeUndefined();
  });

  it.each(["toString", "constructor"])("returns undefined when enum produce named %s is left out of an empty produced", (name) => {
    const inheritedName: StationBody = { ...reviewer, produces: [{ name, kind: "value", enum: ["yes", "no"] }] };

    expect(enumValueRefusalOf("reviewer", inheritedName, {})).toBeUndefined();
  });
});
