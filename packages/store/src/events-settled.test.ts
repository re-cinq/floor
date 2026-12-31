import { expect, it } from "vitest";
import { runScenarios, startItems } from "./assembly-run-store.fixtures.js";
import type { EventQueue, FloorEvent } from "./events.js";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

describeOnEachStore("EventStore calls naming no worker on a settled event", ({ events: store }) => {
  const storeAt = (time: string) => store(() => new Date(`2025-03-01T${time}:00Z`));

  const settled = [
    { state: 'dead with the refusal "no station takes kind:agent"', settle: (queue: EventQueue, event: FloorEvent) => queue.deadLetter(event.id, "no station takes kind:agent") },
    { state: "acked", settle: (queue: EventQueue, event: FloorEvent) => queue.ack(event.id) },
    { state: "dropped", settle: (queue: EventQueue, event: FloorEvent) => queue.dropByName(event.name) },
  ];
  const calls = [
    { does: "acks", act: (queue: EventQueue, id: string) => queue.ack(id) },
    { does: "fails", act: (queue: EventQueue, id: string) => queue.fail(id, "agent pod crashed") },
    { does: "dead-letters", act: (queue: EventQueue, id: string) => queue.deadLetter(id, "agent pod crashed") },
  ];

  it.each(settled.flatMap((ending) => calls.map((call) => ({ ...ending, ...call }))))("keeps an event $state at 11:00 as it was when a call naming no worker $does it at 12:00", async ({ settle, act }) => {
    const event = await storeAt("11:00").enqueue({ name: `node.${fakeRunId()}.start`, payload: {} });
    await settle(storeAt("11:00"), event);
    const before = await storeAt("11:00").get(event.id);

    await act(storeAt("12:00"), event.id);
    const after = await storeAt("12:00").get(event.id);

    expect(after).toEqual(before);
  });
});

describeOnEachStore(
  "the run journal of a dispatch given up",
  (harness) => {
    async function reviewDispatched(): Promise<{ runId: string; eventId: string }> {
      await runScenarios(harness).seedReviewLine();
      const { run } = await harness.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });
      const { visit } = await harness.runs().openVisit(run.id, "review", 1);
      const dispatch = await harness.events().enqueue({ name: "station_run.dispatch", payload: { visitId: visit.id }, runId: run.id, tags: ["kind:agent"] });

      return { runId: run.id, eventId: dispatch.id };
    }

    it("journals one visit_gave_up when a dispatch dead since 00:00 is dead-lettered again at 00:07", async () => {
      const { runId, eventId } = await reviewDispatched();
      await harness.events().deadLetter(eventId, "no station takes kind:agent");

      await harness.events(() => new Date("2026-01-01T00:07:00Z")).deadLetter(eventId, "agent pod crashed");
      const page = await harness.journal().since(runId, 0, 100);

      expect(page!.items.map((entry) => entry.kind)).toEqual(["visit_opened", "visit_gave_up"]);
    });
  },
  { needs: ["runs", "definitions", "journal"] },
);
