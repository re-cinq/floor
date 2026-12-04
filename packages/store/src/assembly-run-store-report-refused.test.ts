import { describe, expect, it } from "vitest";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { FIXED_NOW, setupStoreFixture } from "./assembly-run-store.fixtures.js";

const { store, events, openEntryVisit } = setupStoreFixture();

describe("AssemblyRunStore.report, refusing a different report", () => {
  it("keeps the first report, worker and finish time after refusing a different one", async () => {
    const { visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" }, "first-worker");
    await store().report(visitId, { outcome: "failed" }, "second-worker").catch(() => undefined);
    const visit = await store().visit(visitId);

    expect(visit).toMatchObject({ report: { outcome: "success" }, worker: "first-worker", finishedAt: FIXED_NOW });
  });
});

describe("AssemblyRunStore.cancel, on a settled run", () => {
  it("keeps the first outcome, reason and settle event when cancelled again", async () => {
    const { runId } = await openEntryVisit();

    await store().cancel(runId, "first");
    await store().cancel(runId, "second").catch(() => undefined);
    const run = await store().get(runId);
    const settleEvents = (await events().listByRun(runId)).filter((event) => event.name === "internal.run.settled");

    expect({ run, settleCount: settleEvents.length }).toMatchObject({ run: { outcome: "cancelled", reason: "first" }, settleCount: 1 });
  });
});

describe("AssemblyRunStore.fail, on a settled run", () => {
  it("refuses failing a cancelled run and keeps its outcome, reason and one settle event", async () => {
    const { runId } = await openEntryVisit();

    await store().cancel(runId, "first");
    const refusal = await store()
      .fail(runId, "second")
      .catch((error: unknown) => error);
    const run = await store().get(runId);
    const settleEvents = (await events().listByRun(runId)).filter((event) => event.name === "internal.run.settled");

    expect({ refusal, run, settleCount: settleEvents.length }).toMatchObject({
      refusal: new Refusal(`run "${runId}" is already finished`),
      run: { outcome: "cancelled", reason: "first" },
      settleCount: 1,
    });
  });
});

describe("AssemblyRunStore.report, on an unknown visit", () => {
  it("refuses a visit id the store never issued and posts nothing", async () => {
    const { runId } = await openEntryVisit();
    const eventsBefore = await events().listByRun(runId);
    const claimableBefore = await events().claimableCount();

    const refusal = await store()
      .report("00000000-0000-4000-8000-000000000099", { outcome: "success" })
      .catch((error: unknown) => error);
    const eventsPosted = (await events().listByRun(runId)).length - eventsBefore.length;
    const claimablePosted = (await events().claimableCount()) - claimableBefore;

    expect({ refusal, eventsPosted, claimablePosted }).toMatchObject({
      refusal: new Refusal('no visit "00000000-0000-4000-8000-000000000099"'),
      eventsPosted: 0,
      claimablePosted: 0,
    });
  });
});

describe("AssemblyRunStore.settle, on an unknown run", () => {
  it("refuses a run id the store never issued and posts nothing", async () => {
    await openEntryVisit();
    const claimableBefore = await events().claimableCount();

    const refusal = await store()
      .settle("00000000-0000-4000-8000-000000000098")
      .catch((error: unknown) => error);
    const claimablePosted = (await events().claimableCount()) - claimableBefore;

    expect({ refusal, claimablePosted }).toMatchObject({
      refusal: new Refusal('no run "00000000-0000-4000-8000-000000000098"'),
      claimablePosted: 0,
    });
  });
});
