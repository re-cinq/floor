import { describe, expect, it, vi } from "vitest";
import { runClaimLoop } from "./claim-loop.js";
import { fakeFloor, fakeResources, fakeSecrets, type FakeCalls, type FakeFloor } from "./claim-loop.fixtures.js";
import type { ListedAgent } from "./domain/recipe-sweep.js";

const VISIT = "0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b";
const NOON = Date.parse("2026-11-28T12:00:00Z");
const MINUTE = 60_000;
const NEVER_ARRIVED = "its report never arrived";

function agent(given: Partial<ListedAgent> = {}): ListedAgent {
  return { name: `floor-${VISIT}`, phase: "Succeeded", createdAt: "2026-11-28T11:00:00Z", completedAt: "2026-11-28T11:58:00Z", ...given };
}

function callsOf(spied: unknown): unknown[][] {
  return (spied as { mock: { calls: unknown[][] } }).mock.calls;
}

function timesCalled(spied: unknown): number {
  return callsOf(spied).length;
}

interface Scenario {
  agents: ListedAgent[];
  times?: number[];
  floor?: Partial<FakeCalls>;
  endedGraceMs?: number;
  endedCheckMs?: number;
}

async function ticked(scenario: Scenario): Promise<{ floor: FakeFloor; listed: ReturnType<typeof vi.fn>; errors: unknown[] }> {
  const times = scenario.times ?? [NOON];
  const floor = fakeFloor(scenario.floor);
  const listed = vi.fn(() => Promise.resolve(scenario.agents));
  const errors: unknown[] = [];
  let tick = 0;

  await runClaimLoop({
    clusterId: "east",
    floor: floor.client,
    resources: fakeResources({ agents: listed }),
    secrets: fakeSecrets(),
    tags: [],
    endedGraceMs: scenario.endedGraceMs,
    endedCheckMs: scenario.endedCheckMs,
    now: () => times[Math.min(tick, times.length - 1)]!,
    sleep: async () => {
      tick += 1;
    },
    running: () => tick < times.length,
    onError: (error) => errors.push(error),
  });

  return { floor, listed, errors };
}

describe("runClaimLoop: an Agent that ended without its visit reporting", () => {
  it("fails the visit of a Succeeded Agent two minutes after it completed, once, saying its report never arrived", async () => {
    const { floor } = await ticked({ agents: [agent()] });

    expect(floor.failEnded).toHaveBeenCalledExactlyOnceWith(VISIT, expect.stringContaining(NEVER_ARRIVED));
  });

  it("says which phase the Agent ended in, though it never reports success for it", async () => {
    const { floor } = await ticked({ agents: [agent()] });

    expect(floor.failEnded).toHaveBeenCalledWith(VISIT, "the agent ended (Succeeded) and its report never arrived");
  });

  it("fails the visit of a Failed Agent two minutes after it completed, once", async () => {
    const { floor } = await ticked({ agents: [agent({ phase: "Failed" })] });

    expect(floor.failEnded).toHaveBeenCalledExactlyOnceWith(VISIT, "the agent ended (Failed) and its report never arrived");
  });

  it("reports nothing for an Agent that completed 30 seconds ago, inside the grace", async () => {
    const { floor } = await ticked({ agents: [agent({ completedAt: "2026-11-28T11:59:30Z" })] });

    expect(floor.failEnded).not.toHaveBeenCalled();
  });

  it("reports nothing for a Running Agent", async () => {
    const { floor } = await ticked({ agents: [agent({ phase: "Running", completedAt: undefined })] });

    expect(floor.failEnded).not.toHaveBeenCalled();
  });

  it("takes a visit the floor already holds a report for as done: no error, and not asked again a minute later", async () => {
    const { floor, errors } = await ticked({ agents: [agent()], times: [NOON, NOON + MINUTE, NOON + 2 * MINUTE], floor: { failEnded: vi.fn(() => Promise.resolve("settled" as const)) } });

    expect({ asked: timesCalled(floor.failEnded), errors }).toEqual({ asked: 1, errors: [] });
  });

  it("reports a visit once though its Agent is still listed at the next checks", async () => {
    const { floor } = await ticked({ agents: [agent()], times: [NOON, NOON + MINUTE, NOON + 2 * MINUTE] });

    expect(floor.failEnded).toHaveBeenCalledTimes(1);
  });

  it("tries again at the next check when the floor could not be reached, telling onError", async () => {
    const down = new Error("the floor refused POST /station-runs/…/sink with 503");
    const failEnded = vi.fn<FakeCalls["failEnded"]>().mockRejectedValueOnce(down).mockResolvedValue("failed");
    const { floor, errors } = await ticked({ agents: [agent()], times: [NOON, NOON + MINUTE], floor: { failEnded } });

    expect({ asked: timesCalled(floor.failEnded), errors }).toEqual({ asked: 2, errors: [down] });
  });

  it("waits the grace from when it first saw a finished Agent whose status carries no completion time", async () => {
    const { floor } = await ticked({ agents: [agent({ completedAt: undefined })], times: [NOON, NOON + MINUTE] });

    expect(callsOf(floor.failEnded)).toEqual([[VISIT, "the agent ended (Succeeded) and its report never arrived"]]);
  });

  it("lists the Agents once over ticks at 0, 20 and 40 seconds, and again at 60", async () => {
    const { listed } = await ticked({ agents: [], times: [NOON, NOON + 20_000, NOON + 40_000, NOON + MINUTE] });

    expect(listed).toHaveBeenCalledTimes(2);
  });

  it("goes on claiming when the Agents cannot be listed, telling onError", async () => {
    const forbidden = new Error("list agents: 403");
    const floor = fakeFloor();
    const errors: unknown[] = [];
    let tick = 0;

    await runClaimLoop({
      clusterId: "east",
      floor: floor.client,
      resources: fakeResources({ agents: vi.fn(() => Promise.reject(forbidden)) }),
      secrets: fakeSecrets(),
      tags: [],
      now: () => NOON,
      sleep: async () => {
        tick += 1;
      },
      running: () => tick < 2,
      onError: (error) => errors.push(error),
    });

    expect({ claims: timesCalled(floor.claim), errors }).toEqual({ claims: 2, errors: [forbidden] });
  });

  it("holds to the grace and the cadence it is given: 5 seconds each", async () => {
    const { floor, listed } = await ticked({ agents: [agent({ completedAt: "2026-11-28T11:59:54Z" })], times: [NOON - 5_000, NOON], endedGraceMs: 5_000, endedCheckMs: 5_000 });

    expect({ listed: timesCalled(listed), failed: timesCalled(floor.failEnded) }).toEqual({ listed: 2, failed: 1 });
  });
});
