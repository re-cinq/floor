import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStores } from "./memory-stores.js";

const CLOCK_NOW = new Date("2026-12-04T10:00:00.000Z");

describe("createMemoryStores with no arguments", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(CLOCK_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stamps an enqueued event with the system clock time", async () => {
    const event = await createMemoryStores().events().enqueue({ name: "node.review.start", payload: {} });

    expect(event).toMatchObject({ createdAt: CLOCK_NOW });
  });
});

describe("MemoryRunStore.metrics", () => {
  it("refuses until it is built", async () => {
    await expect(createMemoryStores().runs().metrics(CLOCK_NOW)).rejects.toThrow(new Error("MemoryRunStore.metrics: not built yet"));
  });
});
