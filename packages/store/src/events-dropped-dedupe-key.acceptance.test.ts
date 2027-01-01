import { expect, it } from "vitest";
import { AGENT_DEFINITION_CHANGED, clusterTag } from "./clusters.js";
import type { EventQueue, FloorEvent } from "./events.js";
import type { SchedulesStore } from "./schedules.js";
import { describeOnEachStore, fakeRunId, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { ScheduleBody } from "./types.js";

type DedupeStores = StoreHarnessWith<"clusters">;

const SCHEDULE_BODY: ScheduleBody = { cron: "0 0 * * *", payload: { greeting: "hi" } };
const NEXT_OCCURRENCE = new Date("2026-01-02T00:00:00Z");

interface SettledCase {
  state: string;
  mark: "ackedAt" | "deadAt" | "droppedAt";
  seed?: (harness: DedupeStores, dedupeKey: string) => Promise<FloorEvent>;
  settle: (harness: DedupeStores, event: FloorEvent) => Promise<void>;
}

const SETTLED_CASES: SettledCase[] = [
  {
    state: "acked",
    mark: "ackedAt",
    settle: (harness, event) => harness.events().ack(event.id),
  },
  {
    state: "dead",
    mark: "deadAt",
    settle: (harness, event) => harness.events().deadLetter(event.id, "handler refused"),
  },
  {
    state: "dropped by name",
    mark: "droppedAt",
    settle: (harness, event) => harness.events().dropByName(event.name),
  },
  {
    state: "dropped with its run",
    mark: "droppedAt",
    settle: (harness, event) => harness.events().dropQueued(event.runId!),
  },
  {
    state: "dropped when its cluster is removed",
    mark: "droppedAt",
    seed: async (harness, dedupeKey) => {
      await harness.clusters().create("east", [], "east-hash");

      return harness.events().enqueue({
        name: AGENT_DEFINITION_CHANGED,
        payload: { id: "reviewer", hash: "h1" },
        tags: [clusterTag("east")],
        dedupeKey,
      });
    },
    settle: async (harness) => {
      await harness.clusters().remove("east");
    },
  },
];

describeOnEachStore(
  "EventStore dedupe key on a settled event",
  (harness) => {
    it.each(SETTLED_CASES)("returns the $state event and enqueues nothing when an enqueue repeats its dedupe key", async ({ mark, seed, settle }) => {
      const initial = seed
        ? await seed(harness, "slot")
        : await harness.events().enqueue({ name: `node.${fakeRunId()}.start`, payload: { attempt: 1 }, runId: fakeRunId(), dedupeKey: "slot" });

      await settle(harness, initial);
      const settled = await harness.events().get(initial.id);
      const repeated = await repeatByKey(harness.events(), initial.name, "slot");
      const { items: queued } = await harness.events().feed({ name: initial.name, limit: 10 });

      expect({
        marked: Boolean(settled?.[mark]),
        repeated,
        queued,
        claimable: await harness.events().claimableCount(),
      }).toEqual({
        marked: true,
        repeated: settled,
        queued: [settled],
        claimable: 0,
      });
    });

    it("returns the dropped event and enqueues nothing when an enqueue under another name repeats its dedupe key", async () => {
      const name = `node.${fakeRunId()}.start`;
      const otherName = `node.${fakeRunId()}.start`;
      const dropped = await harness.events().enqueue({ name, payload: {}, runId: fakeRunId(), dedupeKey: "cross-name-slot" });

      await harness.events().dropByName(name);

      const repeated = await repeatByKey(harness.events(), otherName, "cross-name-slot");
      const claimable = await claimedIds(harness.events(), [name, otherName]);

      expect({ repeatedId: repeated.id, claimable }).toEqual({
        repeatedId: dropped.id,
        claimable: [],
      });
    });

    it("leaves an event of another name pending and holding its key when a name is dropped", async () => {
      const name = `node.${fakeRunId()}.start`;
      const otherName = `node.${fakeRunId()}.start`;
      await harness.events().enqueue({ name, payload: {}, runId: fakeRunId(), dedupeKey: "dropped-slot" });
      const kept = await harness.events().enqueue({ name: otherName, payload: {}, runId: fakeRunId(), dedupeKey: "kept-slot" });

      await harness.events().dropByName(name);

      const repeated = await repeatByKey(harness.events(), otherName, "kept-slot");
      const claimable = await claimedIds(harness.events(), [name, otherName]);

      expect({ repeatedId: repeated.id, claimable }).toEqual({
        repeatedId: kept.id,
        claimable: [kept.id],
      });
    });
  },
  { needs: ["clusters"] },
);

describeOnEachStore(
  "SchedulesStore replacement tick after drop",
  (harness) => {
    it("keeps the dropped tick's key with it while enqueuing a replacement tick when put again with the same cron", async () => {
      const schedules = harness.schedules();
      await schedules.put("nightly", SCHEDULE_BODY);
      const first = (await schedules.pending("nightly"))!;

      const replacement = await replaceSchedulePayload(schedules, "nightly", { greeting: "bye" });
      const repeated = first.dedupeKey ? await repeatByKey(harness.events(), first.name, first.dedupeKey) : null;

      expect({
        replacementIdDiffers: replacement !== null && replacement.id !== first.id,
        replacementPayload: replacement?.payload,
        replacementAt: replacement?.availableAt,
        repeatedId: repeated?.id,
        claimable: await harness.events().claimableCount(),
      }).toEqual({
        replacementIdDiffers: true,
        replacementPayload: { greeting: "bye", scheduledFor: NEXT_OCCURRENCE.toISOString() },
        replacementAt: NEXT_OCCURRENCE,
        repeatedId: first.id,
        claimable: 1,
      });
    });

    it("keeps the dropped tick's key with it while enqueuing a replacement tick when removed and put back with the same body", async () => {
      const schedules = harness.schedules();
      await schedules.put("nightly", SCHEDULE_BODY);
      const first = (await schedules.pending("nightly"))!;

      await schedules.remove("nightly");
      await schedules.put("nightly", SCHEDULE_BODY);
      const replacement = await schedules.pending("nightly");
      const repeated = first.dedupeKey ? await repeatByKey(harness.events(), first.name, first.dedupeKey) : null;

      expect({
        replacementIdDiffers: replacement !== null && replacement.id !== first.id,
        replacementAt: replacement?.availableAt,
        repeatedId: repeated?.id,
        claimable: await harness.events().claimableCount(),
      }).toEqual({
        replacementIdDiffers: true,
        replacementAt: NEXT_OCCURRENCE,
        repeatedId: first.id,
        claimable: 1,
      });
    });

    it("enqueues a fresh tick when a schedule is updated and then reverted to a body whose earlier tick was dropped", async () => {
      const schedules = harness.schedules();
      await schedules.put("nightly", SCHEDULE_BODY);
      const first = (await schedules.pending("nightly"))!;

      await replaceSchedulePayload(schedules, "nightly", { greeting: "bye" });
      await schedules.put("nightly", SCHEDULE_BODY);
      const restored = await schedules.pending("nightly");
      const repeated = first.dedupeKey ? await repeatByKey(harness.events(), first.name, first.dedupeKey) : null;

      expect({
        restoredIdDiffers: restored !== null && restored.id !== first.id,
        restoredPayload: restored?.payload,
        repeatedId: repeated?.id,
        claimable: await harness.events().claimableCount(),
      }).toEqual({
        restoredIdDiffers: true,
        restoredPayload: { greeting: "hi", scheduledFor: NEXT_OCCURRENCE.toISOString() },
        repeatedId: first.id,
        claimable: 1,
      });
    });

    it("enqueues nothing when a triggered tick advances to the occurrence put already holds", async () => {
      const schedules = harness.schedules();
      await schedules.put("nightly", SCHEDULE_BODY);
      const triggered = (await schedules.trigger("nightly"))!;

      await schedules.enqueueNext("nightly", new Date((triggered.payload as { scheduledFor: string }).scheduledFor));
      const { items: ticks } = await harness.events().feed({ name: triggered.name, limit: 100 });

      expect(ticks.filter((event) => event.availableAt.getTime() === NEXT_OCCURRENCE.getTime())).toHaveLength(1);
    });
  },
  { needs: ["schedules"] },
);

async function repeatByKey(queue: EventQueue, name: string, dedupeKey: string) {
  return queue.enqueue({ name, payload: { retry: true }, dedupeKey });
}

async function claimedIds(queue: EventQueue, names: string[]): Promise<string[]> {
  const claimed = await queue.claim({ names, limit: 10, claimedBy: "worker" });

  return claimed.map((event) => event.id);
}

async function replaceSchedulePayload(schedules: SchedulesStore, name: string, payload: Record<string, unknown>) {
  await schedules.put(name, { ...SCHEDULE_BODY, payload });

  return schedules.pending(name);
}
