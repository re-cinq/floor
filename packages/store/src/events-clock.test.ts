import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

const ACK_INSTANT = new Date("2025-03-01T00:00:00Z");
const DROP_INSTANT = new Date("2025-04-01T00:00:00Z");
const DROP_BY_NAME_INSTANT = new Date("2025-05-01T00:00:00Z");

describeOnEachStore("EventStore.ack", ({ events: store }) => {
  it("stamps ackedAt with the store's clock", async () => {
    const runId = fakeRunId();
    const event = await store(() => ACK_INSTANT).enqueue({ name: "node.review.start", payload: {}, runId });

    await store(() => ACK_INSTANT).ack(event.id);

    const [acked] = await store().listByRun(runId);

    expect(acked.ackedAt).toEqual(ACK_INSTANT);
  });
});

describeOnEachStore("EventStore.dropQueued", ({ events: store }) => {
  it("stamps droppedAt with the store's clock", async () => {
    const runId = fakeRunId();
    await store().enqueue({ name: "node.review.start", payload: {}, runId });

    await store(() => DROP_INSTANT).dropQueued(runId);

    const [dropped] = await store().listByRun(runId);

    expect(dropped.droppedAt).toEqual(DROP_INSTANT);
  });
});

describeOnEachStore("EventStore.dropByName", ({ events: store }) => {
  it("stamps droppedAt with the store's clock", async () => {
    const name = `node.${fakeRunId()}.start`;
    const event = await store().enqueue({ name, payload: {}, runId: fakeRunId() });

    await store(() => DROP_BY_NAME_INSTANT).dropByName(name);

    const dropped = await store().get(event.id);

    expect(dropped?.droppedAt).toEqual(DROP_BY_NAME_INSTANT);
  });
});
