import { expect, it } from "vitest";
import type { EventQueue } from "./events.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore.renew", ({ events: store }) => {
  const dispatch = { names: ["station_run.dispatch"], limit: 10 };
  const storeAt = (time: string) => store(() => new Date(`2025-03-01T${time}:00Z`));

  async function dispatchClaimedByA() {
    const event = await storeAt("12:00").enqueue({ name: "station_run.dispatch", payload: {} });
    await storeAt("12:00").claim({ ...dispatch, claimedBy: "worker-a" });

    return event;
  }

  it("keeps a dispatch claimed at 12:00 and renewed at 12:04 from another worker's claim at 12:06", async () => {
    const event = await dispatchClaimedByA();

    const renewed = await storeAt("12:04").renew(event.id, "worker-a");
    const takenByB = await storeAt("12:06").claim({ ...dispatch, claimedBy: "worker-b" });

    expect({ renewed, takenByB }).toEqual({ renewed: true, takenByB: [] });
  });

  it("answers false to worker A renewing at 12:07 a dispatch worker B took at 12:06, leaving it stale for worker C at 12:12", async () => {
    const event = await dispatchClaimedByA();
    await storeAt("12:06").claim({ ...dispatch, claimedBy: "worker-b" });

    const renewed = await storeAt("12:07").renew(event.id, "worker-a");
    const takenByC = await storeAt("12:12").claim({ ...dispatch, claimedBy: "worker-c" });

    expect({ renewed, takenByC: takenByC.map((taken) => taken.id) }).toEqual({ renewed: false, takenByC: [event.id] });
  });

  const endedClaims = [
    { target: "a dispatch it acked", end: async (queue: EventQueue, id: string) => queue.ack(id) },
    { target: "a dispatch it failed back to the queue", end: async (queue: EventQueue, id: string) => queue.fail(id, "boom") },
    { target: "a dispatch it dead-lettered", end: async (queue: EventQueue, id: string) => queue.deadLetter(id, "boom") },
  ];

  it.each(endedClaims)("answers false to worker A renewing at 12:04 $target", async ({ end }) => {
    const event = await dispatchClaimedByA();
    await end(storeAt("12:00"), event.id);

    const renewed = await storeAt("12:04").renew(event.id, "worker-a");

    expect(renewed).toEqual(false);
  });

  it("gives worker B at 12:10 a dispatch worker A last renewed at 12:04, and worker C at 12:11 nothing", async () => {
    const event = await dispatchClaimedByA();
    await storeAt("12:04").renew(event.id, "worker-a");

    const takenByB = await storeAt("12:10").claim({ ...dispatch, claimedBy: "worker-b" });
    const takenByC = await storeAt("12:11").claim({ ...dispatch, claimedBy: "worker-c" });

    expect({ takenByB: takenByB.map((taken) => taken.id), takenByC: takenByC.map((taken) => taken.id) }).toEqual({
      takenByB: [event.id],
      takenByC: [],
    });
  });
});
