import { expect, it } from "vitest";
import type { EventQueue } from "./events.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const CLAIM_INSTANT = new Date("2025-03-01T12:00:00Z");
const RENEW_INSTANT = new Date("2025-03-01T12:04:00Z");
const SECOND_CLAIM_INSTANT = new Date("2025-03-01T12:06:00Z");
const FORMER_RENEW_INSTANT = new Date("2025-03-01T12:07:00Z");
const THIRD_CLAIM_INSTANT = new Date("2025-03-01T12:12:00Z");

describeOnEachStore("EventStore.renew", ({ events: store }) => {
  const dispatch = { names: ["station_run.dispatch"], limit: 10 };

  async function dispatchClaimedByA() {
    const event = await store(() => CLAIM_INSTANT).enqueue({ name: "station_run.dispatch", payload: {} });
    await store(() => CLAIM_INSTANT).claim({ ...dispatch, claimedBy: "worker-a" });

    return event;
  }

  it("keeps a dispatch claimed at 12:00 and renewed at 12:04 from another worker's claim at 12:06", async () => {
    const event = await dispatchClaimedByA();

    const renewed = await store(() => RENEW_INSTANT).renew(event.id, "worker-a");
    const takenByB = await store(() => SECOND_CLAIM_INSTANT).claim({ ...dispatch, claimedBy: "worker-b" });

    expect({ renewed, takenByB }).toEqual({ renewed: true, takenByB: [] });
  });

  it("answers false to worker A renewing at 12:07 a dispatch worker B took at 12:06, leaving it stale for worker C at 12:12", async () => {
    const event = await dispatchClaimedByA();
    await store(() => SECOND_CLAIM_INSTANT).claim({ ...dispatch, claimedBy: "worker-b" });

    const renewed = await store(() => FORMER_RENEW_INSTANT).renew(event.id, "worker-a");
    const takenByC = await store(() => THIRD_CLAIM_INSTANT).claim({ ...dispatch, claimedBy: "worker-c" });

    expect({ renewed, takenByC: takenByC.map((taken) => taken.id) }).toEqual({ renewed: false, takenByC: [event.id] });
  });

  const endedClaims = [
    { target: "a dispatch it acked", end: async (queue: EventQueue, id: string) => queue.ack(id) },
    { target: "a dispatch it failed back to the queue", end: async (queue: EventQueue, id: string) => queue.fail(id, "boom") },
    { target: "a dispatch it dead-lettered", end: async (queue: EventQueue, id: string) => queue.deadLetter(id, "boom") },
  ];

  it.each(endedClaims)("answers false to worker A renewing at 12:04 $target", async ({ end }) => {
    const event = await dispatchClaimedByA();
    await end(store(() => CLAIM_INSTANT), event.id);

    const renewed = await store(() => RENEW_INSTANT).renew(event.id, "worker-a");

    expect(renewed).toEqual(false);
  });
});
