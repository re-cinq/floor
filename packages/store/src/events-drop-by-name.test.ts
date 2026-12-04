import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore.dropByName", ({ events: store }) => {
  it("frees the dedupe key, so a new event can take it", async () => {
    const name = `node.${fakeRunId()}.start`;
    const runId = fakeRunId();
    const dropped = await store().enqueue({ name, payload: {}, runId, dedupeKey: "slot" });

    await store().dropByName(name);

    const replacement = await store().enqueue({ name, payload: {}, runId, dedupeKey: "slot" });
    const claimed = await store().claim({ names: [name], limit: 10, claimedBy: "worker" });

    expect({ isNew: replacement.id !== dropped.id, claimedIds: claimed.map((event) => event.id) }).toEqual({
      isNew: true,
      claimedIds: [replacement.id],
    });
  });

  it("leaves a claimed event for its worker", async () => {
    const name = `node.${fakeRunId()}.start`;
    const event = await store().enqueue({ name, payload: {}, runId: fakeRunId() });
    await store().claim({ names: [name], limit: 1, claimedBy: "worker" });

    await store().dropByName(name);

    const claimed = await store().get(event.id);

    expect(claimed?.droppedAt).toEqual(null);
  });
});
