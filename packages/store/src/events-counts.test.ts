import { expect, it } from "vitest";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore counts", ({ events: store }) => {
  it("counts the pending and claimed events as claimable and only the dead-lettered one as dead", async () => {
    const queue = `counts.${fakeRunId()}`;
    const counts = async () => ({ claimable: await store().claimableCount(), dead: await store().deadCount() });
    const before = await counts();
    const [, , acked, dead] = await Promise.all(
      ["pending", "claimed", "acked", "dead", "dropped"].map((suffix) => store().enqueue({ name: `${queue}.${suffix}`, payload: {}, runId: fakeRunId() })),
    );
    await store().claim({ names: [`${queue}.claimed`, `${queue}.acked`, `${queue}.dead`], limit: 10, claimedBy: "worker" });
    await Promise.all([store().ack(acked!.id), store().deadLetter(dead!.id, "gave up")]);
    await store().dropByName(`${queue}.dropped`);

    const after = await counts();

    expect({ claimable: after.claimable - before.claimable, dead: after.dead - before.dead }).toEqual({ claimable: 2, dead: 1 });
  });
});
