import { describe, expect, it } from "vitest";
import type { EventsFeedPage, FloorEvent } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

interface SettledPostCase {
  state: string;
  mark: "ackedAt" | "deadAt" | "droppedAt";
  settle: (event: FloorEvent) => Promise<void>;
}

const SETTLED_POST_CASES: SettledPostCase[] = [
  {
    state: "acked",
    mark: "ackedAt",
    settle: async ({ id }) => {
      await injectJson(server(), { method: "POST", url: `/events/${id}/ack`, headers: authHeaders() });
    },
  },
  {
    state: "dead",
    mark: "deadAt",
    settle: async ({ id }) => {
      await injectJson(server(), {
        method: "POST",
        url: `/events/${id}/fail`,
        headers: authHeaders(),
        payload: { error: "handler refused", permanent: true },
      });
    },
  },
  {
    state: "dropped",
    mark: "droppedAt",
    settle: ({ name }) => deps().events.dropByName(name),
  },
];

describe("POST /events repeating the dedupe key of a settled event", () => {
  it.each(SETTLED_POST_CASES)("answers 201 with the $state event and enqueues nothing when a post repeats its dedupe key", async ({ mark, settle }) => {
    const initial = await postEvent({ name: "manual.tick", payload: { order: 1 }, dedupeKey: "delivery-1" });
    await settle(initial.result);
    const settled = await readEvent(initial.result.id);

    const repeated = await postEvent({ name: "manual.tick", payload: { order: 2 }, dedupeKey: "delivery-1" });
    const feed = await readFeed("manual.tick");

    expect({
      marked: settled.result[mark] !== null,
      statusCode: repeated.statusCode,
      answered: repeated.result,
      queued: feed.result.items,
    }).toEqual({
      marked: true,
      statusCode: 201,
      answered: settled.result,
      queued: [settled.result],
    });
  });
});

function postEvent(payload: Record<string, unknown>) {
  return injectJson<FloorEvent>(server(), { method: "POST", url: "/events", headers: authHeaders(), payload });
}

function readEvent(id: string) {
  return injectJson<FloorEvent>(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });
}

function readFeed(name: string) {
  return injectJson<EventsFeedPage>(server(), { method: "GET", url: `/events?name=${name}`, headers: authHeaders() });
}
