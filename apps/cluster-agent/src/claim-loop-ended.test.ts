import { describe, expect, it, vi } from "vitest";
import { runClaimLoop, tokenOfHeader, type EndedVisits } from "./claim-loop.js";
import { fakeFloor, fakeResources, fakeSecrets } from "./claim-loop.fixtures.js";
import type { ListedAgent } from "./domain/recipe-sweep.js";

const VISIT = "0b0e7a32-5c55-4e2e-9a64-0f4e6f1d2c3b";
const NOON = Date.parse("2026-11-28T12:00:00Z");
const MINUTE = 60_000;
const DISPATCHED = { [`visit-${VISIT}-token`]: "Authorization: Bearer visit-token-abc" };
const SUCCEEDED_UNREPORTED = { visitId: VISIT, token: "visit-token-abc", reason: "the agent ended (Succeeded) and its report never arrived" };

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
  agents: ListedAgent[] | Error;
  times?: number[];
  keys?: Record<string, string>;
  failEnded?: EndedVisits["failEnded"];
  endedGraceMs?: number;
  endedCheckMs?: number;
}

async function ticked(scenario: Scenario) {
  const times = scenario.times ?? [NOON];
  const { agents } = scenario;
  const listed = vi.fn(() => (agents instanceof Error ? Promise.reject(agents) : Promise.resolve(agents)));
  const readKeys = vi.fn(() => Promise.resolve(scenario.keys ?? DISPATCHED));
  const failEnded = scenario.failEnded ?? vi.fn<EndedVisits["failEnded"]>(() => Promise.resolve("failed"));
  const errors: unknown[] = [];
  const floor = fakeFloor();
  let tick = 0;

  await runClaimLoop({
    clusterId: "east",
    floor: floor.client,
    resources: fakeResources({ agents: listed }),
    secrets: fakeSecrets(),
    tags: [],
    endedVisits: { readKeys, failEnded },
    endedGraceMs: scenario.endedGraceMs,
    endedCheckMs: scenario.endedCheckMs,
    now: () => times[Math.min(tick, times.length - 1)]!,
    sleep: async () => {
      tick += 1;
    },
    running: () => tick < times.length,
    onError: (error) => errors.push(error),
  });

  return { floor, listed, readKeys, failEnded, errors };
}

describe("runClaimLoop: an Agent that ended without its visit reporting", () => {
  it("fails the visit of a Succeeded Agent two minutes after it completed, once, as that visit and saying its report never arrived", async () => {
    const { failEnded } = await ticked({ agents: [agent()] });

    expect(callsOf(failEnded)).toEqual([[SUCCEEDED_UNREPORTED]]);
  });

  it("fails the visit of a Failed Agent two minutes after it completed, once", async () => {
    const { failEnded } = await ticked({ agents: [agent({ phase: "Failed" })] });

    expect(callsOf(failEnded)).toEqual([[{ ...SUCCEEDED_UNREPORTED, reason: "the agent ended (Failed) and its report never arrived" }]]);
  });

  it("reads the visit's token from the secret dispatches write it into", async () => {
    const { readKeys } = await ticked({ agents: [agent()] });

    expect(readKeys).toHaveBeenCalledExactlyOnceWith("agent-secrets");
  });

  it("reports nothing for an Agent that completed 119 seconds ago, a second inside the default grace", async () => {
    const { failEnded } = await ticked({ agents: [agent({ completedAt: "2026-11-28T11:58:01Z" })] });

    expect(failEnded).not.toHaveBeenCalled();
  });

  it("fails the visit of an Agent that completed 120 seconds ago, the default grace to the second", async () => {
    const { failEnded } = await ticked({ agents: [agent({ completedAt: "2026-11-28T11:58:00Z" })] });

    expect(failEnded).toHaveBeenCalledTimes(1);
  });

  it("reports nothing for an Agent that completed 30 seconds ago, inside the grace", async () => {
    const { failEnded } = await ticked({ agents: [agent({ completedAt: "2026-11-28T11:59:30Z" })] });

    expect(failEnded).not.toHaveBeenCalled();
  });

  it("reports nothing for a Running Agent", async () => {
    const { failEnded } = await ticked({ agents: [agent({ phase: "Running", completedAt: undefined })] });

    expect(failEnded).not.toHaveBeenCalled();
  });

  it("forged name: a finished Agent named after a visit this agent holds no token for yields no report, at this check or the next", async () => {
    const { failEnded, errors } = await ticked({ agents: [agent()], keys: {}, times: [NOON, NOON + MINUTE] });

    expect({ reports: timesCalled(failEnded), errors }).toEqual({ reports: 0, errors: [] });
  });

  it("forged name: another visit's token is not used for a visit that has none", async () => {
    const { failEnded } = await ticked({ agents: [agent()], keys: { "visit-1c1f8b43-6d66-4f3f-8b75-1a5f7a2e3d4c-token": "Authorization: Bearer other" } });

    expect(failEnded).not.toHaveBeenCalled();
  });

  it("yields no report for a key that does not hold the header a dispatch writes", async () => {
    const { failEnded } = await ticked({ agents: [agent()], keys: { [`visit-${VISIT}-token`]: "not-a-header" } });

    expect(failEnded).not.toHaveBeenCalled();
  });

  it.each(["settled", "refused"] as const)("takes the floor's answer %s as done: no error, and not asked again a minute later", async (answer) => {
    const { failEnded, errors } = await ticked({ agents: [agent()], times: [NOON, NOON + MINUTE, NOON + 2 * MINUTE], failEnded: vi.fn(() => Promise.resolve(answer)) });

    expect({ asked: timesCalled(failEnded), errors }).toEqual({ asked: 1, errors: [] });
  });

  it("reports a visit once though its Agent is still listed at the next checks", async () => {
    const { failEnded } = await ticked({ agents: [agent()], times: [NOON, NOON + MINUTE, NOON + 2 * MINUTE] });

    expect(failEnded).toHaveBeenCalledTimes(1);
  });

  it("tries again at the next check when the floor could not be reached, telling onError", async () => {
    const down = new Error("the floor refused POST /station-runs/…/sink with 503");
    const failEnded = vi.fn<EndedVisits["failEnded"]>().mockRejectedValueOnce(down).mockResolvedValue("failed");
    const { errors } = await ticked({ agents: [agent()], times: [NOON, NOON + MINUTE], failEnded });

    expect({ asked: timesCalled(failEnded), errors }).toEqual({ asked: 2, errors: [down] });
  });

  it("reports nothing a minute after it first saw a finished Agent whose status carries no completion time", async () => {
    const { failEnded } = await ticked({ agents: [agent({ completedAt: undefined })], times: [NOON, NOON + MINUTE] });

    expect(failEnded).not.toHaveBeenCalled();
  });

  it("fails that visit two minutes after it first saw the Agent finished, once", async () => {
    const { failEnded } = await ticked({ agents: [agent({ completedAt: undefined })], times: [NOON, NOON + MINUTE, NOON + 2 * MINUTE] });

    expect(callsOf(failEnded)).toEqual([[SUCCEEDED_UNREPORTED]]);
  });

  it("lists the Agents once over ticks at 0, 20 and 40 seconds, and again at 60, never reading the secret with none due", async () => {
    const { listed, readKeys } = await ticked({ agents: [], times: [NOON, NOON + 20_000, NOON + 40_000, NOON + MINUTE] });

    expect({ listed: timesCalled(listed), read: timesCalled(readKeys) }).toEqual({ listed: 2, read: 0 });
  });

  it("goes on claiming when the Agents cannot be listed, telling onError", async () => {
    const forbidden = new Error("list agents: 403");
    const { floor, errors } = await ticked({ agents: forbidden, times: [NOON, NOON] });

    expect({ claims: timesCalled(floor.claim), errors }).toEqual({ claims: 2, errors: [forbidden] });
  });

  it("holds to the grace and the cadence it is given: 5 seconds each", async () => {
    const { failEnded, listed } = await ticked({ agents: [agent({ completedAt: "2026-11-28T11:59:54Z" })], times: [NOON - 5_000, NOON], endedGraceMs: 5_000, endedCheckMs: 5_000 });

    expect({ listed: timesCalled(listed), failed: timesCalled(failEnded) }).toEqual({ listed: 2, failed: 1 });
  });

  it("lists no Agent when it was given no way to fail a visit as that visit", async () => {
    const listed = vi.fn(() => Promise.resolve([agent()]));
    let ticks = 0;

    await runClaimLoop({
      clusterId: "east",
      floor: fakeFloor().client,
      resources: fakeResources({ agents: listed }),
      secrets: fakeSecrets(),
      tags: [],
      sleep: async () => {
        ticks += 1;
      },
      running: () => ticks === 0,
    });

    expect(listed).not.toHaveBeenCalled();
  });
});

describe("tokenOfHeader", () => {
  it.each([
    ["Authorization: Bearer visit-token-abc", "visit-token-abc"],
    ["Authorization: Bearer ", null],
    ["Bearer visit-token-abc", null],
    [undefined, null],
  ])("reads %j as %j", (header, token) => {
    expect(tokenOfHeader(header)).toBe(token);
  });
});
