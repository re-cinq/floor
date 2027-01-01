import { describe, expect, it } from "vitest";
import { FIXED_NOW, describeOnEachStore } from "./store-harness.fixtures.js";
import { isValidCron, isValidTimezone } from "./schedules.js";
import type { ScheduleBody } from "./types.js";

const SCHEDULE_BODY: ScheduleBody = { cron: "0 0 * * *", payload: { greeting: "hi" } };
const NEXT_OCCURRENCE = new Date("2026-01-02T00:00:00Z");
const TICK_NAME = "schedule.nightly.tick";

const needs = { needs: ["schedules" as const] };

describeOnEachStore("SchedulesStore.put", (harness) => {
  it("enqueues a pending event at the next occurrence", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);

    const pending = await schedules.pending("nightly");

    expect(pending?.availableAt).toEqual(NEXT_OCCURRENCE);
  });

  it("leaves exactly one pending event when put again", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    await schedules.put("nightly", { ...SCHEDULE_BODY, cron: "0 6 * * *" });

    expect(await harness.events().claimableCount()).toBe(1);
  });

  it("leaves a pending event with the new payload when put again with the same cron", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    await schedules.put("nightly", { ...SCHEDULE_BODY, payload: { greeting: "bye" } });

    expect(await schedules.pending("nightly")).toMatchObject({
      availableAt: NEXT_OCCURRENCE,
      payload: { greeting: "bye" },
    });
  });

  it("puts the payload description weekly in the pending event when only that field changes from nightly", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", { ...SCHEDULE_BODY, payload: { description: "nightly" } });
    await schedules.put("nightly", { ...SCHEDULE_BODY, payload: { description: "weekly" } });

    expect(await schedules.pending("nightly")).toMatchObject({
      availableAt: NEXT_OCCURRENCE,
      payload: { description: "weekly" },
    });
  });

  it("replaces the pending event's id when put again", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    const before = (await schedules.pending("nightly"))!;

    await schedules.put("nightly", { ...SCHEDULE_BODY, cron: "0 6 * * *" });
    const after = (await schedules.pending("nightly"))!;

    expect(after.id).not.toBe(before.id);
  });

  it("leaves the pending event untouched when put again with an identical body", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    const before = (await schedules.pending("nightly"))!;

    await schedules.put("nightly", { ...SCHEDULE_BODY });
    const after = (await schedules.pending("nightly"))!;

    expect(after.id).toBe(before.id);
  });

  it("returns created:false when put again with an identical body", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);

    const result = await schedules.put("nightly", { ...SCHEDULE_BODY });

    expect(result.created).toBe(false);
  });

  it("computes the occurrence in the schedule's own timezone, not UTC", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", { ...SCHEDULE_BODY, timezone: "Europe/Berlin" });

    const pending = await schedules.pending("nightly");

    expect(pending?.availableAt).toEqual(new Date("2026-01-01T23:00:00Z"));
  });
}, needs);

describeOnEachStore("SchedulesStore.enqueueNext", (harness) => {
  it("is safe to call twice: still exactly one row for the occurrence", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    const pending = (await schedules.pending("nightly"))!;

    await schedules.enqueueNext("nightly", pending.availableAt);
    await schedules.enqueueNext("nightly", pending.availableAt);

    const { items: ticks } = await harness.events().feed({ name: TICK_NAME, limit: 100 });

    expect(ticks.filter((event) => event.availableAt.getTime() === pending.availableAt.getTime())).toHaveLength(1);
  });

  it("leaves exactly one unacked tick, at the following occurrence, once the current one is acked", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    const first = (await schedules.pending("nightly"))!;

    await harness.events().ack(first.id);
    await schedules.enqueueNext("nightly", first.availableAt);

    expect(await harness.events().claimableCount()).toBe(1);
  });

  it("returns null once the schedule is archived", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    await schedules.remove("nightly");

    expect(await schedules.enqueueNext("nightly", FIXED_NOW)).toBeNull();
  });
}, needs);

describeOnEachStore("SchedulesStore.remove", (harness) => {
  it("leaves no pending event", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    await schedules.remove("nightly");

    expect(await schedules.pending("nightly")).toBeNull();
  });

  it("is pending again at the same occurrence when put back with the body it was removed with", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    await schedules.remove("nightly");
    await schedules.put("nightly", SCHEDULE_BODY);

    expect(await schedules.pending("nightly")).toMatchObject({ availableAt: NEXT_OCCURRENCE });
  });
}, needs);

describeOnEachStore("SchedulesStore.trigger", (harness) => {
  it("does not move the pending event", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    const before = (await schedules.pending("nightly"))!;

    await schedules.trigger("nightly");
    const after = (await schedules.pending("nightly"))!;

    expect(after.id).toBe(before.id);
  });

  it("adds one extra, unresolved event for the name", async () => {
    const schedules = harness.schedules();
    await schedules.put("nightly", SCHEDULE_BODY);
    await schedules.trigger("nightly");

    expect(await harness.events().claimableCount()).toBe(2);
  });

  it("returns null for a schedule that was never put", async () => {
    expect(await harness.schedules().trigger("missing")).toBeNull();
  });
}, needs);

describe("isValidCron", () => {
  it("accepts a well-formed expression", () => {
    expect(isValidCron("0 0 * * *")).toBe(true);
  });

  it("rejects a malformed expression", () => {
    expect(isValidCron("not a cron")).toBe(false);
  });
});

describe("isValidTimezone", () => {
  it("accepts a known IANA zone", () => {
    expect(isValidTimezone("Europe/Berlin")).toBe(true);
  });

  it("rejects an unknown zone", () => {
    expect(isValidTimezone("Not/AZone")).toBe(false);
  });
});
