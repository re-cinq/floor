import { afterEach, describe, expect, it } from "vitest";
import { createDispatchQueue } from "../test-floor/dispatch-queue.js";
import { BEARER, FLOOR_NOW as NOW, claimedOf, claimResponseOf, failResponseOf, floorHarness, SHOUT_CLAIM } from "./test-floor.fixtures.js";

const BOOM = JSON.stringify({ error: "boom", permanent: false });

const ackResponseOf = (url: string, id: string): Promise<Response> =>
  fetch(`${url}/events/${id}/ack`, { method: "POST", headers: BEARER, signal: AbortSignal.timeout(5000) });

describe("test floor changes", () => {
  const harness = floorHarness();

  async function floorRecordingChanges(queue = createDispatchQueue(() => NOW)) {
    const changes: string[][] = [];
    const floor = await harness.start({ queue, dispatchChanged: (floorVisitIds: string[]) => changes.push(floorVisitIds) });

    return { floor, changes };
  }


  async function floorWithClaimedVisit1() {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    const { floor, changes } = await floorRecordingChanges(queue);
    const [{ id }] = await claimedOf(floor.url);

    return { floor, changes, id, queue };
  }

  afterEach(async () => {
    await harness.cleanUp();
  });

  it("reports visit-1 and visit-2 as changed when a claim of station:shout limit 2 hands out both dispatches", async () => {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    queue.open("visit-2", "station:shout");
    const { floor, changes } = await floorRecordingChanges(queue);
    await claimResponseOf(floor.url, JSON.stringify({ tags: ["station:shout"], limit: 2 }));

    expect(changes).toEqual([["visit-1", "visit-2"]]);
  });

  it("reports no change when a claim of station:shout hands out nothing", async () => {
    const { floor, changes } = await floorRecordingChanges();
    await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect(changes).toEqual([]);
  });

  it("reports no change when a claim of station:shout hands out only the abort of ended visit-1", async () => {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    queue.end("visit-1");
    const { floor, changes } = await floorRecordingChanges(queue);
    await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect(changes).toEqual([]);
  });

  it("reports only visit-2 when a claim of station:shout hands out the dispatch of visit-2 and the abort of ended visit-1", async () => {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    queue.end("visit-1");
    queue.open("visit-2", "station:shout");
    const { floor, changes } = await floorRecordingChanges(queue);
    await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect(changes).toEqual([["visit-2"]]);
  });

  it("reports visit-1 after its claim when its claimed dispatch fails with boom", async () => {
    const { floor, changes, id } = await floorWithClaimedVisit1();
    await failResponseOf(floor.url, id, BOOM);

    expect(changes).toEqual([["visit-1"], ["visit-1"]]);
  });

  it("reports only the claim of visit-1 when its dispatch is acked", async () => {
    const { floor, changes, id } = await floorWithClaimedVisit1();
    await ackResponseOf(floor.url, id);

    expect(changes).toEqual([["visit-1"]]);
  });

  it("reports only the claim of visit-1 when no-such-event is acked and failed and the abort of ended visit-1 fails", async () => {
    const { floor, changes, queue } = await floorWithClaimedVisit1();
    queue.end("visit-1");
    const [{ id: abortId }] = await claimedOf(floor.url);
    await ackResponseOf(floor.url, "no-such-event");
    await failResponseOf(floor.url, "no-such-event", BOOM);
    await failResponseOf(floor.url, abortId, BOOM);

    expect(changes).toEqual([["visit-1"]]);
  });
});
