import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

const NOW = new Date("2025-06-01T12:00:00Z");
const OLD = new Date("2025-06-01T00:00:00Z");
const RECENT = new Date("2025-06-01T11:59:00Z");

describeOnEachStore("EventStore.unclaimedDispatches", ({ events: store }) => {
  it("finds none when the old dispatches are claimed or dropped, the other event is not a dispatch and the unclaimed one is recent", async () => {
    const dispatch = "station_run.dispatch";
    await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId(), tags: ["gpu"] });
    await store(() => OLD).claim({ names: [dispatch], tags: ["gpu"], limit: 1, claimedBy: "worker" });
    const droppedRunId = fakeRunId();
    await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: droppedRunId });
    await store(() => OLD).dropQueued(droppedRunId);
    await store(() => OLD).enqueue({ name: "station_run.abort", payload: {}, runId: fakeRunId() });
    await store(() => RECENT).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });

    const found = await store().unclaimedDispatches(NOW);

    expect(found).toEqual([]);
  });

  it("finds the old unclaimed dispatch, but not one exactly at the window's edge nor an acked or dead one", async () => {
    const dispatch = "station_run.dispatch";
    const windowEdge = new Date(NOW.getTime() - 30 * 60_000);
    const acked = await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });
    await store(() => OLD).claim({ names: [dispatch], limit: 1, claimedBy: "worker" });
    await store(() => OLD).ack(acked.id);
    const dead = await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });
    await store(() => OLD).deadLetter(dead.id, "gave up");
    await store(() => windowEdge).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });
    const oldUnclaimed = await store(() => OLD).enqueue({ name: dispatch, payload: {}, runId: fakeRunId() });

    const found = await store().unclaimedDispatches(NOW);

    expect(found.map((event) => event.id)).toEqual([oldUnclaimed.id]);
  });
});

const DISPATCH = "station_run.dispatch";
const MS_PER_MINUTE = 60_000;

function atMinute(minutes: number, extraMs = 0): Date {
  return new Date(OLD.getTime() + minutes * MS_PER_MINUTE + extraMs);
}

describeOnEachStore("EventStore.unclaimedDispatches of a claimed or held dispatch", ({ events: store }) => {
  async function enqueued(minute: number, input: { tags?: string[]; availableAt?: Date } = {}): Promise<string> {
    const event = await store(() => atMinute(minute)).enqueue({ name: DISPATCH, payload: {}, runId: fakeRunId(), ...input });

    return event.id;
  }

  async function claimedAt(minute: number): Promise<void> {
    await store(() => atMinute(minute)).claim({ names: [DISPATCH], limit: 1, claimedBy: "worker" });
  }

  async function listedAt(now: Date): Promise<string[]> {
    return (await store().unclaimedDispatches(now)).map((event) => event.id);
  }

  it.each([
    { claim: "made at minute 30", minute: 30 },
    { claim: "made at minute 1 and gone stale", minute: 1 },
  ])("lists nothing at minute 31 for a dispatch whose claim was $claim", async ({ minute }) => {
    await enqueued(0);
    await claimedAt(minute);

    expect(await listedAt(atMinute(31))).toEqual([]);
  });

  it("lists nothing at minute 31 for a dispatch claimed and failed back at minute 29", async () => {
    const id = await enqueued(0);

    await claimedAt(29);
    await store(() => atMinute(29)).fail(id, "image pull failed", "worker");

    expect(await listedAt(atMinute(31))).toEqual([]);
  });

  it("lists nothing at minute 120 for a dispatch claimed and failed back at minute 29", async () => {
    const id = await enqueued(0);

    await claimedAt(29);
    await store(() => atMinute(29)).fail(id, "image pull failed", "worker");

    expect(await listedAt(atMinute(120))).toEqual([]);
  });

  it("lists nothing at minute 35 for a dispatch enqueued at minute 10 with a not_before of minute 0", async () => {
    await enqueued(10, { availableAt: atMinute(0) });

    expect(await listedAt(atMinute(35))).toEqual([]);
  });

  it.each([
    { when: "minute 31, during the hold", now: atMinute(31) },
    { when: "minute 65, 30 minutes after the hold", now: atMinute(65) },
  ])("lists nothing at $when, for a dispatch held until minute 35", async ({ now }) => {
    await enqueued(0, { tags: ["kind:agent"] });
    await store(() => atMinute(1)).deferPendingAgentDispatches(atMinute(35));

    expect(await listedAt(now)).toEqual([]);
  });

  it("lists a dispatch held until minute 35 once it is 1 ms past minute 65", async () => {
    const id = await enqueued(0, { tags: ["kind:agent"] });

    await store(() => atMinute(1)).deferPendingAgentDispatches(atMinute(35));

    expect(await listedAt(atMinute(65, 1))).toEqual([id]);
  });
});
