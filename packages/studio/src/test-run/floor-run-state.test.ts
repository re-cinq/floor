import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FloorEventView } from "@re-cinq/floor-contracts";
import { dispatchOf, floorRunStateOf } from "./floor-run-state.js";
import { FOLDER, runView, visitView } from "./floor-run-state.fixtures.js";
import type { VisitState } from "./test-visit.js";
import { humanApprovalLine, reviewLoopLine, serviceLine } from "./test-run.fixtures.js";

const draft = { kind: "file", ref: "blob-9f2", by: "0001-write-1" } as const;
const settledAt = "2026-12-05T10:05:00.000Z";
const writeFinishedAt = "2026-12-05T10:00:09.000Z";
const topicEntry = { name: "topic", kind: "value", ref: "tides", by: "start" };
const writeReported = visitView({
  id: "0001-write-1",
  report: { outcome: "success", produced: { draft: "blob-9f2" } },
  finishedAt: writeFinishedAt,
});
const visitStateOf = (id: string): VisitState => ({
  id,
  label: id,
  nodeId: id.split("-")[1],
  iteration: 1,
  station: "draft-writer",
  kind: "agent",
  needs: {},
  report: { outcome: "success" },
  openedAt: "2026-12-05T09:00:01.000Z",
});
const copiedWriteAndReview = [
  { ...visitStateOf("001-write-1"), copiedFrom: "review-loop-20261205-090000" },
  { ...visitStateOf("002-review-1"), copiedFrom: "review-loop-20261205-090000" },
];
const topic = { kind: "value", ref: "tides", by: "start" } as const;
const givenOf = {folder: FOLDER, line: reviewLoopLine, run: runView(), bag: { topic }, visits: [] };

describe("floorRunStateOf", () => {
  it("throws when a visit is at ghost, which review-loop does not have", () => {
    const visits = [visitView({ nodeId: "ghost" })];

    expect(() => floorRunStateOf({ ...givenOf, visits })).toThrow(new Error("node ghost is not in the line"));
  });

  it.each(["exploded", "toString", "constructor"])("throws when the run settled with the outcome %s", (outcome) => {
    const run = runView({ outcome, finishedAt: settledAt });

    expect(() => floorRunStateOf({ ...givenOf, run })).toThrow(new Error(`the run settled with the outcome ${outcome}, which Studio does not know`));
  });

  it("settles with error and its reason when the floor lost the worker", () => {
    const run = runView({ outcome: "error", reason: "the floor lost the worker", finishedAt: settledAt });

    expect(floorRunStateOf({ ...givenOf, run })).toMatchObject({ status: "settled", ending: { outcome: "error", reason: "the floor lost the worker" } });
  });

  it("settles with cancelled and its reason when the floor cancelled the run", () => {
    const run = runView({ outcome: "cancelled", reason: "stopped by the maintainer", finishedAt: settledAt });

    expect(floorRunStateOf({ ...givenOf, run })).toMatchObject({ status: "settled", ending: { outcome: "cancelled", reason: "stopped by the maintainer" } });
  });

  it("settles with failed and its reason when the line reached its fail node", () => {
    const run = runView({ outcome: "failed", reason: 'node "write" reported "failed"', finishedAt: settledAt });

    expect(floorRunStateOf({ ...givenOf, run })).toMatchObject({ status: "settled", ending: { outcome: "failed", reason: 'node "write" reported "failed"' } });
  });

  it("settles with iteration_max and its reason when review sent the draft back past its budget", () => {
    const run = runView({ outcome: "iteration_max", reason: "review exceeded 3 iterations", finishedAt: settledAt });

    expect(floorRunStateOf({ ...givenOf, run })).toMatchObject({ status: "settled", ending: { outcome: "iteration_max", reason: "review exceeded 3 iterations" } });
  });

  it("keeps running with the error of a failed write visit when the run is still open", () => {
    const failed = visitView({ id: "0001-write-1", report: { outcome: "failed", error: "no draft" }, finishedAt: writeFinishedAt });

    expect(floorRunStateOf({ ...givenOf, visits: [failed] })).toMatchObject({
      status: "running",
      visits: [{ id: "0001-write-1", report: { outcome: "failed", error: "no draft" }, reportedAt: writeFinishedAt }],
    });
  });

  it("settles with no actions when the floor cancelled the run while a service visit at publish is open", () => {
    const visits = [visitView({ id: "0001-publish-1", nodeId: "publish" })];
    const run = runView({ lineId: "service-line", outcome: "cancelled", finishedAt: settledAt });

    expect(floorRunStateOf({ ...givenOf, line: serviceLine, run, visits }).actions).toEqual({});
  });

  it("runs with no actions while an agent visit at write is open", () => {
    const visits = [visitView({ id: "0001-write-1" })];

    expect(floorRunStateOf({ ...givenOf, visits }).actions).toEqual({});
  });

  it("waits with the report action of success while a service visit at publish is open", () => {
    const visits = [visitView({ id: "0001-publish-1", nodeId: "publish" })];
    const run = runView({ lineId: "service-line" });

    expect(floorRunStateOf({ ...givenOf, line: serviceLine, run, visits })).toMatchObject({
      status: "waiting",
      visits: [{ kind: "service", station: "publisher" }],
      actions: { "0001-publish-1": [{ kind: "report", outcome: "success", fields: [], others: [] }] },
    });
  });

  it("answers by worker deploy-bot when the floor recorded it on the reported publish visit", () => {
    const reported = visitView({ id: "0001-publish-1", nodeId: "publish", worker: "deploy-bot", report: { outcome: "success" }, finishedAt: writeFinishedAt });
    const run = runView({ lineId: "service-line" });

    expect(floorRunStateOf({ ...givenOf, line: serviceLine, run, visits: [reported] }).visits).toMatchObject([{ answeredBy: { worker: "deploy-bot" } }]);
  });

  it("waits with its event and report actions while a human visit at approve is open", () => {
    const visits = [visitView({ id: "0001-approve-1", nodeId: "approve" })];
    const run = runView({ lineId: "human-approval" });

    expect(floorRunStateOf({ ...givenOf, line: humanApprovalLine, run, visits })).toMatchObject({
      status: "waiting",
      visits: [{ kind: "stand-in", station: "approve-release" }],
      actions: {
        "0001-approve-1": [
          { kind: "event", outcome: "approved", event: "release.answered", payload: { decision: "approved" } },
          { kind: "event", outcome: "rejected", event: "release.answered", payload: { decision: "rejected" } },
          { kind: "report", outcome: "escalated", fields: [], others: [] },
        ],
      },
    });
  });

  it("runs with no actions when the floor cancelled the human visit at approve and the run is still open", () => {
    const cancelled = visitView({ id: "0001-approve-1", nodeId: "approve", finishedAt: writeFinishedAt });
    const run = runView({ lineId: "human-approval" });

    expect(floorRunStateOf({ ...givenOf, line: humanApprovalLine, run, visits: [cancelled] })).toEqual({
      folder: FOLDER,
      lineId: "human-approval",
      status: "running",
      visits: [
        { id: "0001-approve-1", floorVisitId: "0001-approve-1", label: "001-approve-1", nodeId: "approve", iteration: 1, station: "approve-release", kind: "stand-in", needs: {}, report: null, openedAt: "2026-12-05T10:00:01.000Z", reportedAt: writeFinishedAt },
      ],
      actions: {},
      bag: [topicEntry],
    });
  });

  it("shows a reported visit at the done marker with no station and no actions when the run is still open", () => {
    const reported = visitView({ id: "0003-done-1", nodeId: "done", report: { outcome: "success" }, finishedAt: "2026-12-05T10:00:30.000Z" });

    expect(floorRunStateOf({ ...givenOf, visits: [reported] })).toEqual({
      folder: FOLDER,
      lineId: "review-loop",
      status: "running",
      visits: [
        { id: "0003-done-1", floorVisitId: "0003-done-1", label: "001-done-1", nodeId: "done", iteration: 1, station: null, kind: "marker", needs: {}, report: { outcome: "success" }, openedAt: "2026-12-05T10:00:01.000Z", reportedAt: "2026-12-05T10:00:30.000Z" },
      ],
      actions: {},
      bag: [topicEntry],
    });
  });

  it("states costUsd 0.0421 and agentDurationMs 8400 when the floor visit carries that cost, and neither when its cost is null", () => {
    const priced = visitView({ id: "0001-write-1", cost: { costUsd: 0.0421, durationMs: 8400 }, report: { outcome: "success" }, finishedAt: writeFinishedAt });
    const unpriced = visitView({ id: "0002-review-1", nodeId: "review", cost: null, report: { outcome: "approved" }, finishedAt: writeFinishedAt });

    const { visits } = floorRunStateOf({ ...givenOf, visits: [priced, unpriced] });
    const costFields = visits.map((visit) => Object.fromEntries(Object.entries(visit).filter(([key]) => key === "costUsd" || key === "agentDurationMs")));

    expect(costFields).toStrictEqual([{ costUsd: 0.0421, agentDurationMs: 8400 }, {}]);
  });

  it("gives the agent visit at write the folder of its id inside the run folder", () => {
    const visits = [visitView({ id: "9c1e4f0a-0000-4000-8000-000000000001" })];

    expect(floorRunStateOf({ ...givenOf, visits }).visits).toMatchObject([{ folder: join(FOLDER, "9c1e4f0a-0000-4000-8000-000000000001") }]);
  });

  it("runs with no visits and no actions when nothing is open yet", () => {
    expect(floorRunStateOf(givenOf)).toEqual({
      folder: FOLDER,
      lineId: "review-loop",
      status: "running",
      visits: [],
      actions: {},
      bag: [topicEntry],
    });
  });

  it("shows value need topic as its text and file need draft as its blob hash", () => {
    const writeOpened = visitView({ id: "0001-write-1", brief: { needs: { topic: "tides" }, iteration: 1 } });
    const reviewOpened = visitView({ id: "0002-review-1", nodeId: "review", brief: { needs: { draft: "blob-9f2" }, iteration: 1 } });

    expect(floorRunStateOf({ ...givenOf, visits: [writeOpened, reviewOpened] }).visits).toMatchObject([{ needs: { topic: "tides" } }, { needs: { draft: "blob-9f2" } }]);
  });

  it("labels the visits 001-write-1, 002-review-1, 003-write-2 and 004-review-2 by position, node and iteration", () => {
    const visits = [
      visitView({ id: "9c1e4f0a-0000-4000-8000-000000000001", nodeId: "write", iteration: 1 }),
      visitView({ id: "2b7d5a3c-0000-4000-8000-000000000002", nodeId: "review", iteration: 1 }),
      visitView({ id: "7f3a9d21-0000-4000-8000-000000000003", nodeId: "write", iteration: 2 }),
      visitView({ id: "5e8c0b64-0000-4000-8000-000000000004", nodeId: "review", iteration: 2 }),
    ];

    expect(floorRunStateOf({ ...givenOf, visits }).visits.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: "9c1e4f0a-0000-4000-8000-000000000001", label: "001-write-1" },
      { id: "2b7d5a3c-0000-4000-8000-000000000002", label: "002-review-1" },
      { id: "7f3a9d21-0000-4000-8000-000000000003", label: "003-write-2" },
      { id: "5e8c0b64-0000-4000-8000-000000000004", label: "004-review-2" },
    ]);
  });

  it("continues the labels after the copied visits, so a replay's own visit is 003-write-2 after 001-write-1 and 002-review-1", () => {
    const visits = [visitView({ id: "7f3a9d21-0000-4000-8000-000000000003", nodeId: "write", iteration: 1 })];

    expect(floorRunStateOf({ ...givenOf, copied: copiedWriteAndReview, visits }).visits).toMatchObject([{ label: "003-write-2" }]);
  });

  it("labels a replay's own write visit 003-write-3 when the floor restarted its iteration at 1 after two copied writes", () => {
    const copied = [
      { ...visitStateOf("001-write-1"), copiedFrom: "review-loop-20261205-090000" },
      { ...visitStateOf("002-write-2"), copiedFrom: "review-loop-20261205-090000" },
    ];
    const visits = [visitView({ id: "7f3a9d21-0000-4000-8000-000000000003", nodeId: "write", iteration: 1 })];

    expect(floorRunStateOf({ ...givenOf, copied, visits }).visits).toMatchObject([{ label: "003-write-3" }]);
  });

  it("settles finished with both visits in opening order and the bag from start and from write when the run succeeded", () => {
    const reviewReported = visitView({ id: "0002-review-1", nodeId: "review", report: { outcome: "approved" }, finishedAt: "2026-12-05T10:00:20.000Z", openedAt: "2026-12-05T10:00:10.000Z" });
    const run = runView({ outcome: "success", finishedAt: "2026-12-05T10:00:20.000Z" });

    expect(floorRunStateOf({ ...givenOf, run, bag: { topic, draft }, visits: [writeReported, reviewReported] })).toEqual({
      folder: FOLDER,
      lineId: "review-loop",
      status: "settled",
      ending: { outcome: "finished" },
      visits: [
        { id: "0001-write-1", floorVisitId: "0001-write-1", label: "001-write-1", nodeId: "write", iteration: 1, station: "draft-writer", kind: "agent", folder: join(FOLDER, "0001-write-1"), needs: {}, report: writeReported.report, openedAt: "2026-12-05T10:00:01.000Z", reportedAt: writeFinishedAt },
        { id: "0002-review-1", floorVisitId: "0002-review-1", label: "002-review-1", nodeId: "review", iteration: 1, station: "reviewer", kind: "stand-in", needs: {}, report: { outcome: "approved" }, openedAt: "2026-12-05T10:00:10.000Z", reportedAt: "2026-12-05T10:00:20.000Z" },
      ],
      actions: {},
      bag: [
        topicEntry,
        { name: "draft", kind: "file", ref: "blob-9f2", by: "0001-write-1" },
      ],
    });
  });
});

const queuedAt = "2026-12-05T10:00:02.000Z";
const dispatchEvent = (overrides: Partial<FloorEventView> = {}): FloorEventView => ({
  id: "event-1",
  name: "station_run.dispatch",
  payload: { visitId: "visit-1" },
  dedupeKey: null,
  tags: ["station:builder"],
  runId: "run-1",
  availableAt: queuedAt,
  createdAt: queuedAt,
  claimedAt: null,
  claimedBy: null,
  ackedAt: null,
  attempts: 0,
  lastError: null,
  deadAt: null,
  droppedAt: null,
  ...overrides,
});

describe("dispatchOf", () => {
  it("is just the tag for a dispatch nobody claimed", () => {
    expect(dispatchOf(dispatchEvent())).toEqual({ tag: "station:builder" });
  });

  it("names the station tag among the event's tags", () => {
    expect(dispatchOf(dispatchEvent({ tags: ["urgent", "station:builder"] }))).toEqual({ tag: "station:builder" });
  });

  it("falls back to the first tag when none starts with station:", () => {
    expect(dispatchOf(dispatchEvent({ tags: ["urgent", "other"] }))).toEqual({ tag: "urgent" });
  });

  it("adds who claimed it and when once claimed", () => {
    expect(dispatchOf(dispatchEvent({ claimedBy: "worker-7", claimedAt: queuedAt }))).toEqual({ tag: "station:builder", claimedBy: "worker-7", claimedAt: queuedAt });
  });

  it("gives up with the last error once dead-lettered", () => {
    expect(dispatchOf(dispatchEvent({ deadAt: queuedAt, lastError: "no builder can run this" }))).toEqual({ tag: "station:builder", gaveUp: "no builder can run this" });
  });

  it.each([
    { case: "a failed attempt still queued", overrides: { lastError: "boom" } },
    { case: "a dead-letter without an error", overrides: { deadAt: queuedAt } },
  ])("does not give up for $case", ({ overrides }) => {
    expect(dispatchOf(dispatchEvent(overrides))).toEqual({ tag: "station:builder" });
  });
});
