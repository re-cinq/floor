import { expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";

const CLAIM_INSTANT = new Date("2025-03-01T12:00:00Z");
const RENEW_INSTANT = new Date("2025-03-01T12:04:00Z");
const SECOND_CLAIM_INSTANT = new Date("2025-03-01T12:06:00Z");

describeOnEachStore("EventStore.renew", ({ events: store }) => {
  it("keeps a dispatch claimed at 12:00 and renewed at 12:04 from another worker's claim at 12:06", async () => {
    const dispatch = { names: ["station_run.dispatch"], limit: 10 };
    const event = await store(() => CLAIM_INSTANT).enqueue({ name: "station_run.dispatch", payload: {} });
    await store(() => CLAIM_INSTANT).claim({ ...dispatch, claimedBy: "worker-a" });

    const renewed = await store(() => RENEW_INSTANT).renew(event.id, "worker-a");
    const takenByB = await store(() => SECOND_CLAIM_INSTANT).claim({ ...dispatch, claimedBy: "worker-b" });

    expect({ renewed, takenByB }).toEqual({ renewed: true, takenByB: [] });
  });
});
