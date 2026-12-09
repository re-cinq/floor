import { describe, expect, it } from "vitest";
import { costWording, dispatchWording, givenMarkOf, isCurrentVisit, latestVisitOf, nextVisitOf, outcomeLineOf, outcomeWording, runRelative, totalOf, visitLabelOf, visitMetaOf } from "./test-visit-wording";

const loop = [
  { id: "001-write-1", nodeId: "write" },
  { id: "002-review-1", nodeId: "review" },
  { id: "003-write-2", nodeId: "write" },
  { id: "004-review-2", nodeId: "review" },
];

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

describe("isCurrentVisit", () => {
  const agentRunning = { kind: "agent", report: null };
  const standInWaiting = { kind: "stand-in", report: null };
  const reported = { kind: "agent", report: { outcome: "success" } };

  it.each([
    { name: "returns true for an agent visit still running in a running run", visit: agentRunning, runStatus: "running" as const, expected: true },
    { name: "returns true for a stand-in visit waiting for a person in a waiting run", visit: standInWaiting, runStatus: "waiting" as const, expected: true },
    { name: "returns false for a reported visit in a running run", visit: reported, runStatus: "running" as const, expected: false },
    { name: "returns false for an unreported visit in a settled run", visit: agentRunning, runStatus: "settled" as const, expected: false },
    { name: "returns false for an unreported visit in a stopped run", visit: agentRunning, runStatus: "stopped" as const, expected: false },
    { name: "returns false for an unreported visit when the run state is not read yet", visit: agentRunning, runStatus: undefined, expected: false },
  ])("$name", ({ visit, runStatus, expected }) => {
    expect(isCurrentVisit(visit, runStatus)).toBe(expected);
  });

  it("returns true for both unreported visits of parallel branches in a running run", () => {
    const branches = [{ kind: "agent", report: null }, { kind: "agent", report: null }];

    expect(branches.map((visit) => isCurrentVisit(visit, "running"))).toEqual([true, true]);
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

describe("nextVisitOf", () => {
  it.each([
    { name: "returns undefined when the walk ended with no next node", from: "001-write-1", nextNode: undefined, expected: undefined },
    { name: "returns undefined when the run has not opened the next node yet", from: "001-write-1", nextNode: "publish", expected: undefined },
    { name: "returns 004-review-2 not 002-review-1 when looping from 003-write-2 to review", from: "003-write-2", nextNode: "review", expected: "004-review-2" },
    { name: "returns undefined when the given visit is the last one", from: "004-review-2", nextNode: "review", expected: undefined },
  ])("$name", ({ from, nextNode, expected }) => {
    expect(nextVisitOf(loop, { id: from }, nextNode)?.id).toEqual(expected);
  });
});

describe("latestVisitOf", () => {
  it.each([
    { name: "returns undefined when the node has no visit", visits: loop, nodeId: "publish", expected: undefined },
    { name: "returns 003-write-2 when write was visited twice", visits: loop, nodeId: "write", expected: "003-write-2" },
    { name: "returns undefined when the run has no visits", visits: [], nodeId: "write", expected: undefined },
  ])("$name", ({ visits, nodeId, expected }) => {
    expect(latestVisitOf(visits, nodeId)?.id).toEqual(expected);
  });
});

describe("outcomeLineOf", () => {
  it.each([
    { name: "returns success · The draft is written to draft.md. when success with that description", outcome: "success", description: "The draft is written to draft.md.", expected: "success · The draft is written to draft.md." },
    { name: "returns success alone when success without description", outcome: "success", description: undefined, expected: "success" },
    { name: "returns undefined when no outcome and no description", outcome: undefined, description: undefined, expected: undefined },
  ])("$name", ({ outcome, description, expected }) => {
    expect(outcomeLineOf(outcome, description)).toEqual(expected);
  });
});

describe("visitMetaOf", () => {
  it("leaves the description out of 1's meta line when the station has none", () => {
    expect(visitMetaOf({ id: "001-review-1" }, { kind: "human", station: "review", description: undefined })).toEqual("Visit 1 · you stand in for review");
  });

  it("names an agent station and its description in visit 2's meta line", () => {
    expect(visitMetaOf({ id: "002-write-1" }, { kind: "agent", station: "write", description: "Drafts the post." })).toEqual("Visit 2 · agent write · Drafts the post.");
  });

  it("names a service station's worker in 1's meta line", () => {
    expect(visitMetaOf({ id: "001-hello-1" }, { kind: "service", station: "hello", description: undefined })).toEqual("Visit 1 · worker of hello");
  });

  it("names a service station's worker and its description in 1's meta line", () => {
    expect(visitMetaOf({ id: "001-hello-1" }, { kind: "service", station: "hello", description: "Greets by name." })).toEqual("Visit 1 · worker of hello · Greets by name.");
  });
});

describe("visit numbers of a floor run's visits", () => {
  const secondVisit = { id: "3e5f9a10-0000-4000-8000-000000000002", label: "002-review-1", nodeId: "review" };

  it("heads the second visit Visit 2, review although its id starts with 3", () => {
    expect(visitLabelOf(secondVisit)).toEqual("Visit 2, review");
  });

  it("leaves the floor visit out of 2's meta line when the id is the label", () => {
    expect(visitMetaOf({ id: "002-review-1" }, { kind: "agent", station: "reviewer", description: undefined })).toEqual("Visit 2 · agent reviewer");
  });

  it("starts the second visit's meta line with Visit 2 although its id starts with 3, and ends it with its floor visit id", () => {
    expect(visitMetaOf(secondVisit, { kind: "agent", station: "reviewer", description: undefined })).toEqual(
      "Visit 2 · agent reviewer · floor visit 3e5f9a10-0000-4000-8000-000000000002",
    );
  });
});

describe("dispatchWording", () => {
  it.each([
    { name: "returns empty when the visit has no dispatch", dispatch: undefined, expected: "" },
    { name: "returns waiting for station:builder when no worker has claimed it", dispatch: { tag: "station:builder" }, expected: "waiting for station:builder" },
    { name: "returns claimed by worker-1 when worker-1 claimed it", dispatch: { tag: "station:builder", claimedBy: "worker-1", claimedAt: "2026-12-09T10:00:00.000Z" }, expected: "claimed by worker-1" },
    { name: "returns station:builder gave up: no capacity when it gave up with no capacity", dispatch: { tag: "station:builder", gaveUp: "no capacity" }, expected: "station:builder gave up: no capacity" },
  ])("$name", ({ dispatch, expected }) => {
    expect(dispatchWording(dispatch)).toEqual(expected);
  });
});

describe("givenMarkOf", () => {
  it("marks a missing file with the danger tone", () => {
    expect(givenMarkOf({ missing: true })).toEqual({ text: "missing", tone: "danger" });
  });

  it("rounds a 1300-byte binary file to the nearest KiB, 1 KiB", () => {
    expect(givenMarkOf({ binary: true, size: 1_300 })).toEqual({ text: "binary, 1 KiB" });
  });

  it("gives no mark for a 12-byte text file that is whole", () => {
    expect(givenMarkOf({ size: 12 })).toBeUndefined();
  });

  it("marks a 100 KiB file that is both binary and cut as binary, 100 KiB", () => {
    expect(givenMarkOf({ binary: true, cut: true, size: 102_400 })).toEqual({ text: "binary, 100 KiB" });
  });

  it("marks a file that is missing, binary and cut as missing", () => {
    expect(givenMarkOf({ missing: true, binary: true, cut: true, size: 102_400 })).toEqual({ text: "missing", tone: "danger" });
  });
});
