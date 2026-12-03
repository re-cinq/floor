import { describe, expect, it } from "vitest";
import { entriesOfVisits, modeOf, type TimelineEntry, type VisitMode } from "./timeline.js";
import type { VisitKind } from "./visit-kind.js";

describe("modeOf", () => {
  it.each<{ kind: VisitKind; mode: VisitMode }>([
    { kind: "agent", mode: "local" },
    { kind: "service", mode: "simulated" },
    { kind: "stand-in", mode: "simulated" },
    { kind: "marker", mode: "simulated" },
  ])("records a $kind visit's mode as $mode", ({ kind, mode }) => {
    expect(modeOf(kind)).toBe(mode);
  });
});

describe("entriesOfVisits", () => {
  const runStarted: TimelineEntry = { "at": "2026-12-03T10:00:00.000Z", type: "run_started", line: "review-loop" };
  const writeOpened: TimelineEntry = { "at": "2026-12-03T10:00:01.000Z", type: "visit_opened", visit: "001-write-1", node: "write", iteration: 1, mode: "local" };
  const writeReported: TimelineEntry = { "at": "2026-12-03T10:00:02.000Z", type: "visit_reported", visit: "001-write-1", outcome: "success" };
  const reviewOpened: TimelineEntry = { "at": "2026-12-03T10:00:03.000Z", type: "visit_opened", visit: "002-review-1", node: "review", iteration: 1, mode: "simulated" };
  const runSettled: TimelineEntry = { "at": "2026-12-03T10:00:04.000Z", type: "run_settled", outcome: "finished" };
  const timeline = [runStarted, writeOpened, writeReported, reviewOpened, runSettled];

  it("keeps 001-write-1's visit_opened and visit_reported in order when 001-write-1 is copied", () => {
    expect(entriesOfVisits(timeline, new Set(["001-write-1"]))).toEqual([writeOpened, writeReported]);
  });

  it("drops run_started and run_settled when 001-write-1 and 002-review-1 are copied", () => {
    expect(entriesOfVisits(timeline, new Set(["001-write-1", "002-review-1"])).map(({ type }) => type)).toEqual(["visit_opened", "visit_reported", "visit_opened"]);
  });

  it("drops 002-review-1's entries when only 001-write-1 is copied", () => {
    expect(entriesOfVisits(timeline, new Set(["001-write-1"]))).not.toContainEqual(reviewOpened);
  });

  it("drops an event_received entry when 001-write-1 and 002-review-1 are copied", () => {
    const eventReceived: TimelineEntry = { "at": "2026-12-03T10:00:03.500Z", type: "event_received", event: "approved", payload: {}, answered: ["002-review-1"] };

    expect(entriesOfVisits([...timeline, eventReceived], new Set(["001-write-1", "002-review-1"]))).not.toContainEqual(eventReceived);
  });
});
