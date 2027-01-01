// Schedules (docs/api_sketch.md, "Schedules"): a name, a cron and an event payload, holding exactly one pending event. Handling its tick enqueues the next occurrence.
import { CronExpressionParser } from "cron-parser";
import { definitionHash } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog, PutResult } from "./definitions.js";
import type { EventQueue, FloorEvent } from "./events.js";
import type { ScheduleBody } from "./types.js";

export interface SchedulesStoreDeps {
  definitions: DefinitionCatalog;
  events: EventQueue;
  now: () => Date;
}

export class SchedulesStore {
  constructor(private readonly deps: SchedulesStoreDeps) {}

  /** Stores the version and enqueues the first occurrence, stepping past any dropped tick's key; an existing schedule's old pending event is dropped first. A body identical to the current latest stores nothing and leaves the pending cadence tick untouched, so a repeated create never resets the timer; it enqueues one only when none is unsettled, as after a put that failed between storing and enqueueing. */
  async put(name: string, body: ScheduleBody, createdBy?: string): Promise<PutResult> {
    const current = await this.deps.definitions.latest<ScheduleBody>("schedule", name);
    const hash = definitionHash(body);

    if (current?.hash === hash) {
      await this.ensureCadenceTick(name, body);

      return { hash, created: false };
    }

    await this.deps.events.dropByName(tickName(name));
    const result = await this.deps.definitions.put("schedule", name, body, createdBy);

    await this.enqueueFresh(name, body, nextOccurrence(body, this.deps.now()));

    return result;
  }

  /** Enqueues the tick under the occurrence's key, or under a numbered variant when a dropped tick still holds it. */
  private async enqueueFresh(name: string, body: ScheduleBody, scheduledFor: Date): Promise<FloorEvent> {
    for (let attempt = 0; ; attempt++) {
      const tick = await this.enqueueTick(name, body, scheduledFor, attempt > 0 ? String(attempt) : undefined);

      if (!tick.droppedAt) return tick;
    }
  }

  /** Archives the schedule and drops its pending event. */
  async remove(name: string): Promise<void> {
    await this.deps.events.dropByName(tickName(name));
    await this.deps.definitions.archive("schedule", name);
  }

  async pending(name: string): Promise<FloorEvent | null> {
    return this.deps.events.pendingByName(tickName(name));
  }

  /** One extra event, now; does not touch the pending occurrence. Null for a schedule that is missing or archived. */
  async trigger(name: string): Promise<FloorEvent | null> {
    const schedule = await this.deps.definitions.latest<ScheduleBody>("schedule", name);

    if (!schedule) return null;

    return this.enqueueTick(name, schedule.body, this.deps.now());
  }

  /** The occurrence following `after`; null for a schedule that is missing or archived, so a tick for one no longer live enqueues nothing. */
  async enqueueNext(name: string, after: Date): Promise<FloorEvent | null> {
    const schedule = await this.deps.definitions.latest<ScheduleBody>("schedule", name);

    if (!schedule) return null;

    const scheduledFor = nextOccurrence(schedule.body, after);
    const pending = await this.deps.events.pendingByName(tickName(name));

    if (pending?.availableAt.getTime() === scheduledFor.getTime()) return pending;

    return this.enqueueFresh(name, schedule.body, scheduledFor);
  }

  private async ensureCadenceTick(name: string, body: ScheduleBody): Promise<void> {
    const unsettled = await this.deps.events.unsettledByName(tickName(name));

    if (unsettled.some((tick) => isOccurrence(body, tick))) return;
    await this.enqueueFresh(name, body, nextOccurrence(body, this.deps.now()));
  }

  private async enqueueTick(name: string, body: ScheduleBody, scheduledFor: Date, suffix?: string): Promise<FloorEvent> {
    return this.deps.events.enqueue({
      name: tickName(name),
      payload: { ...body.payload, scheduledFor: scheduledFor.toISOString() },
      availableAt: scheduledFor,
      dedupeKey: `schedule:${name}:${scheduledFor.toISOString()}${suffix ? `:${suffix}` : ""}`,
    });
  }
}

function tickName(name: string): string {
  return `schedule.${name}.tick`;
}

const TICK_NAME = /^schedule\.(.+)\.tick$/;

/** The schedule an event of this name is a tick of; null for any other event. */
export function scheduleOfTick(eventName: string): string | null {
  return TICK_NAME.exec(eventName)?.[1] ?? null;
}

function nextOccurrence(body: ScheduleBody, after: Date): Date {
  // eslint-disable-next-line id-length -- cron-parser's own option name
  const interval = CronExpressionParser.parse(body.cron, { currentDate: after, tz: body.timezone ?? "UTC" });

  return interval.next().toDate();
}

// A trigger's extra tick names the moment it was sent, which the cron does not.
function isOccurrence(body: ScheduleBody, tick: FloorEvent): boolean {
  const scheduledFor = Date.parse((tick.payload as { scheduledFor: string }).scheduledFor);

  return nextOccurrence(body, new Date(scheduledFor - 1)).getTime() === scheduledFor;
}

export function isValidCron(cron: string): boolean {
  try {
    // eslint-disable-next-line id-length -- cron-parser's own option name
    CronExpressionParser.parse(cron, { tz: "UTC" });

    return true;
  } catch {
    return false;
  }
}

export function isValidTimezone(timezone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });

    return true;
  } catch {
    return false;
  }
}
