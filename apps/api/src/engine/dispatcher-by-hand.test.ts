import { describe, expect, it } from "vitest";
import type { LineBody } from "@floor/store";
import { setupTestServer } from "../test-server.js";
import { NEEDY_STATION, WORK_LINE, DispatcherScene } from "./dispatcher.fixtures.js";

const { deps } = setupTestServer();
const { defineLine, startLine, tickUntilIdle, workOpened, postedThenHandled } = new DispatcherScene(deps);

describe("Dispatcher: a start by hand", () => {
  async function checkedByHand() {
    const { runId } = await workOpened();
    const handled = await postedThenHandled("manual.work.check", { runId, requestedBy: "ana" });
    const visits = await deps().runs.visits(runId);

    return { handled, visits };
  }

  it("opens the node the event names in that run's line", async () => {
    const { visits } = await checkedByHand();

    expect(visits.at(-1)).toMatchObject({ nodeId: "check", iteration: 1, requestedBy: "ana" });
  });

  it("acks the start event", async () => {
    const { handled } = await checkedByHand();

    expect(handled.ackedAt).not.toBeNull();
  });
});

describe("Dispatcher: a start by hand on a run already ended", () => {
  const TICKET_LINE: LineBody = { ...WORK_LINE, args: { ticket: { kind: "value", subject: true } } };
  const TICKET = { ticket: { kind: "value", ref: "42", by: "start" } } as const;

  async function workStartedByAnaAfterCancel() {
    const { runId } = await workOpened();

    await deps().runs.cancel(runId, "not needed");
    const handled = await postedThenHandled("node.work.start", { runId, requestedBy: "ana" });

    return { runId, handled };
  }

  async function cancelledBesideAnOpenRun(): Promise<string> {
    await defineLine(TICKET_LINE);
    const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: TICKET });

    await deps().runs.cancel(run.id, "not needed");
    await deps().runs.start({ lineId: "line", repo: "r", startItems: TICKET });

    return run.id;
  }

  it("reopens the run and opens work 2 for ana", async () => {
    const { runId } = await workStartedByAnaAfterCancel();
    const run = await deps().runs.get(runId);
    const visits = await deps().runs.visits(runId);

    expect({ finishedAt: run!.finishedAt, opened: visits.at(-1) }).toMatchObject({ finishedAt: null, opened: { nodeId: "work", iteration: 2, requestedBy: "ana" } });
  });

  it("settles the reopened run as success once work 2 reports", async () => {
    const { runId } = await workStartedByAnaAfterCancel();
    const reopenedWork = (await deps().runs.visits(runId)).at(-1)!;

    await postedThenHandled("station_run.reported", { visitId: reopenedWork.id, report: { outcome: "success" } });
    const run = await deps().runs.get(runId);

    expect(run!.outcome).toBe("success");
  });

  it("dead-letters a start by hand on a run whose ticket another open run holds, leaving it cancelled", async () => {
    const runId = await cancelledBesideAnOpenRun();

    const handled = await postedThenHandled("node.work.start", { runId, requestedBy: "ana" });
    const run = await deps().runs.get(runId);

    expect({ error: handled.deadAt && handled.lastError, outcome: run!.outcome }).toEqual({
      error: expect.stringContaining("is open on its subject \"ticket:42\""),
      outcome: "cancelled",
    });
  });
});

describe("Dispatcher: a start by hand at check, missing its plan, on a run waiting on a human", () => {
  async function checkRefusedWhileWorkWaits() {
    const runId = await startLine(WORK_LINE, { kind: "human", outcomes: ["success"], needs: [], produces: [] });

    await tickUntilIdle();
    await deps().definitions.put("station", "check", NEEDY_STATION);
    const handled = await postedThenHandled("manual.work.check", { runId, requestedBy: "ana" });

    return { runId, handled };
  }

  it("leaves the run open", async () => {
    const { runId } = await checkRefusedWhileWorkWaits();
    const run = await deps().runs.get(runId);

    expect(run).toMatchObject({ outcome: null, finishedAt: null });
  });

  it("leaves the work visit open and posts no station_run.abort", async () => {
    const { runId } = await checkRefusedWhileWorkWaits();
    const visits = await deps().runs.visits(runId);
    const runEvents = await deps().events.listByRun(runId);
    const aborts = runEvents.filter((event) => event.name === "station_run.abort");

    expect({ visits: visits.map(({ nodeId, report }) => ({ nodeId, report })), aborts }).toEqual({ visits: [{ nodeId: "work", report: null }], aborts: [] });
  });

  it("dead-letters the start with the missing need as its last error", async () => {
    const { handled } = await checkRefusedWhileWorkWaits();

    expect({ dead: handled.deadAt !== null, error: handled.lastError }).toEqual({ dead: true, error: 'node "check": missing required need(s) plan' });
  });
});

describe("Dispatcher: a start by hand at done on a run settled as success", () => {
  async function doneStartedByAnaAfterSuccess() {
    const { runId, visits } = await workOpened();

    await postedThenHandled("station_run.reported", { visitId: visits[0]!.id, report: { outcome: "success" } });
    const handled = await postedThenHandled("node.done.start", { runId, requestedBy: "ana" });

    return { runId, handled };
  }

  it("dead-letters the start, naming done as a node that ends a run", async () => {
    const { handled } = await doneStartedByAnaAfterSuccess();

    expect({ dead: handled.deadAt !== null, error: handled.lastError }).toEqual({ dead: true, error: 'node "done" ends a run, so it cannot be started by hand' });
  });

  it("leaves the run success and never reopened", async () => {
    const { runId } = await doneStartedByAnaAfterSuccess();
    const run = await deps().runs.get(runId);
    const runEvents = await deps().events.listByRun(runId);
    const reopened = runEvents.some((event) => event.name === "internal.run.reopened");

    expect({ outcome: run!.outcome, reopened }).toEqual({ outcome: "success", reopened: false });
  });
});
