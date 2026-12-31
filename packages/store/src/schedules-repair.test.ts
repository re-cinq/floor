import { expect, it } from "vitest";
import { SchedulesStore } from "./schedules.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { ScheduleBody } from "./types.js";

const HELLO: ScheduleBody = { cron: "0 0 * * *", payload: { greeting: "hi" } };
const TICK_NAME = "schedule.nightly.tick";
const MIDNIGHT_ON_THE_2ND = new Date("2026-01-02T00:00:00Z");
const SIX_ON_THE_1ST = new Date("2026-01-01T06:00:00Z");
const NOON_ON_THE_3RD = new Date("2026-01-03T12:00:00Z");

type Harness = StoreHarnessWith<"schedules" | "definitions">;

async function putFailedAfterStoring(harness: Harness, body: ScheduleBody): Promise<void> {
  await harness.schedules().put("nightly", HELLO);
  await harness.events().dropByName(TICK_NAME);
  await harness.definitions().put("schedule", "nightly", body);
}

async function putAgainOnThe3rd(harness: Harness): Promise<{ pendingId: string | undefined; claimable: number }> {
  const later = new SchedulesStore({ definitions: harness.definitions(), events: harness.events(), now: () => NOON_ON_THE_3RD });
  await later.put("nightly", HELLO);

  return { pendingId: (await later.pending("nightly"))?.id, claimable: await harness.events(() => NOON_ON_THE_3RD).claimableCount() };
}

async function triggeredAtSix(harness: Harness): Promise<void> {
  const atSix = new SchedulesStore({ definitions: harness.definitions(), events: harness.events(), now: () => SIX_ON_THE_1ST });
  await atSix.trigger("nightly");
}

async function tickTimes(harness: Harness): Promise<Date[]> {
  const { items: entered } = await harness.events().feed({ name: TICK_NAME, limit: 100 });

  return entered.filter((tick) => tick.droppedAt === null).map((tick) => tick.availableAt);
}

describeOnEachStore(
  "a schedule put sent again",
  (harness) => {
    it.each([
      { failed: "a new greeting bye at the same midnight", body: { ...HELLO, payload: { greeting: "bye" } }, greeting: "bye", due: MIDNIGHT_ON_THE_2ND },
      { failed: "a new cron at 06:00", body: { ...HELLO, cron: "0 6 * * *" }, greeting: "hi", due: SIX_ON_THE_1ST },
    ])("enqueues the one tick and answers created false after a put with $failed stored no tick", async ({ body, greeting, due }) => {
      await putFailedAfterStoring(harness, body);

      const { created } = await harness.schedules().put("nightly", body);
      const pending = await harness.schedules().pending("nightly");

      expect({ created, pending, claimable: await harness.events(() => NOON_ON_THE_3RD).claimableCount() }).toMatchObject({
        created: false,
        pending: { availableAt: due, payload: { greeting } },
        claimable: 1,
      });
    });

    it("keeps the one overdue tick of midnight on the 2nd when put again on the 3rd", async () => {
      await harness.schedules().put("nightly", HELLO);
      const before = await harness.schedules().pending("nightly");

      expect(await putAgainOnThe3rd(harness)).toEqual({ pendingId: before?.id, claimable: 1 });
    });

    it("adds no second tick when put again on the 3rd while the tick of the 2nd is being handled", async () => {
      await harness.schedules().put("nightly", HELLO);
      const [handled] = await harness.events(() => MIDNIGHT_ON_THE_2ND).claim({ names: [TICK_NAME], limit: 1, claimedBy: "loop" });

      await putAgainOnThe3rd(harness);
      const { items: ticks } = await harness.events().feed({ name: TICK_NAME, limit: 100 });

      expect(ticks.map((tick) => tick.id)).toEqual([handled.id]);
    });

    it("enqueues the tick of the 2nd when put again with only the trigger tick of 06:00 pending", async () => {
      await putFailedAfterStoring(harness, HELLO);
      await triggeredAtSix(harness);

      await harness.schedules().put("nightly", HELLO);

      expect(await tickTimes(harness)).toEqual([SIX_ON_THE_1ST, MIDNIGHT_ON_THE_2ND]);
    });

    it("adds no tick when put again on the 3rd with the overdue tick of the 2nd behind a later trigger tick", async () => {
      await harness.schedules().put("nightly", HELLO);
      const later = new SchedulesStore({ definitions: harness.definitions(), events: harness.events(), now: () => NOON_ON_THE_3RD });
      await later.trigger("nightly");

      await putAgainOnThe3rd(harness);

      expect(await tickTimes(harness)).toEqual([MIDNIGHT_ON_THE_2ND, NOON_ON_THE_3RD]);
    });
  },
  { needs: ["schedules", "definitions"] },
);
