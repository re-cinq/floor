import { describe, expect, it } from "vitest";
import { openingTabOf } from "./visit-tabs";

describe("openingTabOf", () => {
  it.each([
    { name: "opens What went in for an agent visit still running", visit: { kind: "agent", report: null }, isAnswerable: false, expected: "What went in" },
    { name: "opens What came out for a stand-in visit waiting with an answer form", visit: { kind: "stand-in", report: null }, isAnswerable: true, expected: "What came out" },
    { name: "opens What went in for a service visit with no report and no answer form", visit: { kind: "service", report: null }, isAnswerable: false, expected: "What went in" },
    { name: "opens What came out for an agent visit that reported success", visit: { kind: "agent", report: { outcome: "success", produced: {} } }, isAnswerable: false, expected: "What came out" },
  ] as const)("$name", ({ visit, isAnswerable, expected }) => {
    expect(openingTabOf({ report: visit.report, isAnswerable })).toEqual(expected);
  });
});
