import { describe, expect, it } from "vitest";
import { costWording, outcomeWording, runRelative, totalOf } from "./test-visit-wording";

describe("outcomeWording", () => {
  it.each([
    { name: "returns running when agent visit without report", visit: { kind: "agent", report: null }, expected: "running" },
    { name: "returns waiting when stand-in visit without report", visit: { kind: "stand-in", report: null }, expected: "waiting" },
    { name: "returns approved when stand-in visit reported approved", visit: { kind: "stand-in", report: { outcome: "approved" } }, expected: "approved" },
  ])("$name", ({ visit, expected }) => {
    expect(outcomeWording(visit)).toBe(expected);
  });
});

describe("outcomeWording in a stopped run", () => {
  it("words write's unreported agent visit stopped when the run is stopped", () => {
    expect(outcomeWording({ report: null, kind: "agent" }, "stopped")).toEqual("stopped");
  });
});

describe("costWording", () => {
  it("returns not stated when no cost", () => {
    expect(costWording(undefined)).toBe("not stated");
  });

  it("returns the dollar amount when cost 0.02", () => {
    expect(costWording(0.02)).toBe("$0.02");
  });
});

describe("totalOf", () => {
  it.each([
    { name: "returns cost 0.3 and duration 3000 when visits cost 0.1 and 0.2 and last 1000 and 2000 ms", visits: [{ costUsd: 0.1, agentDurationMs: 1000 }, { costUsd: 0.2, agentDurationMs: 2000 }], total: { costUsd: 0.3, agentDurationMs: 3000 } },
    { name: "returns no cost and no duration when no visit states one", visits: [{}, {}], total: { costUsd: undefined, agentDurationMs: undefined } },
  ])("$name", ({ visits, total }) => {
    expect(totalOf(visits)).toStrictEqual(total);
  });
});

describe("runRelative", () => {
  it.each([
    { name: "keeps a value outside the run folder as given", folder: "runs/abc", value: "approved" },
    { name: "keeps a path in a sibling folder sharing the run folder's name as given", folder: "runs/abc", value: "runs/abc-old/draft.md" },
    { name: "keeps a path as given when the run folder is unknown", folder: undefined, value: "runs/abc/draft.md" },
  ])("$name", ({ folder, value }) => {
    expect(runRelative(folder, value)).toBe(value);
  });
});
