import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore.dropByName", ({ events: store }) => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates specs/events/spec.md#1
  it("keeps the dedupe key with the dropped event, so a repeating post returns it and enqueues nothing", async () => {
    const name = `node.${fakeRunId()}.start`;
    const runId = fakeRunId();
    const dropped = await store().enqueue({ name, payload: {}, runId, dedupeKey: "slot" });

    await store().dropByName(name);

    const repeated = await store().enqueue({ name, payload: {}, runId, dedupeKey: "slot" });
    const claimed = await store().claim({ names: [name], limit: 10, claimedBy: "worker" });

    expect({ repeatedId: repeated.id, claimedIds: claimed.map((event) => event.id) }).toEqual({
      repeatedId: dropped.id,
      claimedIds: [],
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
