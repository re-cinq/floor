import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore calls by a former holder", ({ events: store }) => {
  const dispatch = { names: ["station_run.dispatch"], limit: 10 };
  const storeAt = (time: string) => store(() => new Date(`2025-03-01T${time}:00Z`));

  async function dispatchTakenOverByB() {
    const event = await storeAt("12:00").enqueue({ name: "station_run.dispatch", payload: {} });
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
});
