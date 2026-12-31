import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore calls by a former holder", ({ events: store }) => {
  const dispatch = { names: ["station_run.dispatch"], limit: 10 };
  const storeAt = (time: string) => store(() => new Date(`2025-03-01T${time}:00Z`));

  async function dispatchTakenOverByB({ failedAttempts } = { failedAttempts: 0 }) {
    const event = await storeAt("11:00").enqueue({ name: "station_run.dispatch", payload: {} });

    for (let minute = 0; minute < failedAttempts; minute++) {
      await storeAt(`11:0${minute}`).claim({ ...dispatch, claimedBy: "worker-a" });
      await storeAt(`11:0${minute}`).fail(event.id, "boom");
    }

    await storeAt("12:00").claim({ ...dispatch, claimedBy: "worker-a" });
    await storeAt("12:06").claim({ ...dispatch, claimedBy: "worker-b" });

    return event;
  }

  it("leaves a dispatch worker B took at 12:06 unchanged when worker A acks it at 12:07", async () => {
    const event = await dispatchTakenOverByB();
    const before = await storeAt("12:07").get(event.id);

    await storeAt("12:07").ack(event.id, "worker-a");
    const after = await storeAt("12:07").get(event.id);

    expect(after).toEqual(before);
  });

  it.each([
    { history: "no failed attempt", failedAttempts: 0 },
    { history: "seven failed attempts", failedAttempts: 7 },
  ])("leaves a dispatch with $history that worker B took at 12:06 unchanged when worker A fails it at 12:07", async ({ failedAttempts }) => {
    const event = await dispatchTakenOverByB({ failedAttempts });
    const before = await storeAt("12:07").get(event.id);

    await storeAt("12:07").fail(event.id, "boom", "worker-a");
    const after = await storeAt("12:07").get(event.id);

    expect(after).toEqual(before);
  });
});
