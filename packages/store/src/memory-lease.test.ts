import { describe, expect, it } from "vitest";
import { createMemoryStores } from "./memory-stores.js";

describe("createMemoryStores lease", () => {
  it("answers null for a second acquireLease while the first lease is held", async () => {
    const floor = createMemoryStores();
    await floor.acquireLease();

    expect(await floor.acquireLease()).toBeNull();
  });

  it("answers false from isHeld after release", async () => {
    const lease = await createMemoryStores().acquireLease();

    await lease?.release();

    expect(await lease?.isHeld()).toBe(false);
  });

  it("resolves a second release", async () => {
    const lease = await createMemoryStores().acquireLease();
    await lease?.release();

    await expect(lease?.release()).resolves.toBeUndefined();
  });

  it("gives a new held lease from acquireLease after release", async () => {
    const floor = createMemoryStores();
    const first = await floor.acquireLease();
    await first?.release();

    const second = await floor.acquireLease();

    expect(await second?.isHeld()).toBe(true);
  });

  it("keeps a newer lease held when the first lease is released a second time", async () => {
    const floor = createMemoryStores();
    const first = await floor.acquireLease();
    await first?.release();
    const second = await floor.acquireLease();

    await first?.release();

    expect({ held: await second?.isHeld(), third: await floor.acquireLease() }).toEqual({ held: true, third: null });
  });

  it("answers true from isHeld for the first acquireLease", async () => {
    const lease = await createMemoryStores().acquireLease();

    expect(await lease?.isHeld()).toBe(true);
  });

  it("does not share a lease between two floors", async () => {
    await createMemoryStores().acquireLease();

    const otherLease = await createMemoryStores().acquireLease();

    expect(await otherLease?.isHeld()).toBe(true);
  });
});

describe("createMemoryStores probe", () => {
  it("answers true from reachable and undefined from close", async () => {
    const { probe } = createMemoryStores();

    expect({ reachable: await probe.reachable(), closed: await probe.close() }).toEqual({ reachable: true, closed: undefined });
  });
});
