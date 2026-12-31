import { expect, it } from "vitest";
import type { EventQueue } from "./events.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore calls by a former holder", ({ events: store }) => {
  const dispatch = { names: ["station_run.dispatch"], limit: 10 };
  const storeAt = (time: string) => store(() => new Date(`2025-03-01T${time}:00Z`));

  async function dispatchTakenOverByB(failedAttempts = 0) {
    const event = await storeAt("11:00").enqueue({ name: "station_run.dispatch", payload: {} });

    for (let minute = 0; minute < failedAttempts; minute++) {
      await storeAt(`11:0${minute}`).claim({ ...dispatch, claimedBy: "worker-a" });
      await storeAt(`11:0${minute}`).fail(event.id, "boom");
    }

    await storeAt("12:00").claim({ ...dispatch, claimedBy: "worker-a" });
    await storeAt("12:06").claim({ ...dispatch, claimedBy: "worker-b" });

    return event;
  }

  const at1207 = new Date("2025-03-01T12:07:00Z");
  const acks = { does: "acks", act: (queue: EventQueue, id: string, worker?: string) => queue.ack(id, worker), outcome: "acked", changed: { ackedAt: at1207 } };
  const fails = { does: "fails", act: (queue: EventQueue, id: string, worker?: string) => queue.fail(id, "boom", worker), outcome: "requeued", changed: { claimedAt: null, attempts: 1, lastError: "boom" } };
  const deadLetters = { does: "dead-letters", act: (queue: EventQueue, id: string, worker?: string) => queue.deadLetter(id, "boom", worker), outcome: "dead", changed: { deadAt: at1207, attempts: 1, lastError: "boom" } };

  it.each([
    { ...acks, history: "no failed attempt", failedAttempts: 0 },
    { ...fails, history: "no failed attempt", failedAttempts: 0 },
    { ...fails, history: "seven failed attempts", failedAttempts: 7 },
    { ...deadLetters, history: "no failed attempt", failedAttempts: 0 },
  ])("leaves a dispatch with $history that worker B took at 12:06 unchanged when worker A $does it at 12:07", async ({ act, failedAttempts }) => {
    const event = await dispatchTakenOverByB(failedAttempts);
    const before = await storeAt("12:07").get(event.id);

    await act(storeAt("12:07"), event.id, "worker-a");
    const after = await storeAt("12:07").get(event.id);

    expect(after).toEqual(before);
  });

  const callers = [
    { caller: "worker B naming itself", worker: "worker-b" },
    { caller: "a call naming no worker", worker: undefined },
  ];

  it.each(callers.flatMap((caller) => [acks, fails, deadLetters].map((call) => ({ ...caller, ...call }))))("leaves a dispatch worker B holds $outcome when $caller $does it at 12:07", async ({ act, worker, changed }) => {
    const event = await dispatchTakenOverByB();

    await act(storeAt("12:07"), event.id, worker);

    expect(await storeAt("12:07").get(event.id)).toMatchObject(changed);
  });
});
