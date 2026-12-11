import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { describe, expect, it, vi } from "vitest";
import { runClaimLoop, type ClaimLoopDeps } from "./claim-loop.js";
import { callsOf, dispatchOf, fakeFloor, idleLauncher } from "./testing.js";

async function restsAfterClaims(
  floor: ReturnType<typeof fakeFloor>,
  claimCount: number,
  timings: Pick<ClaimLoopDeps, "idleMs" | "maxIdleMs"> = {},
): Promise<number[]> {
  const clock = simulatedClock(1_000);
  let ticksLeft = claimCount;

  await runLoopOnClock(floor, clock, () => ticksLeft-- > 0, timings);

  return clock.rests;
}

async function runLoopOnClock(
  floor: ReturnType<typeof fakeFloor>,
  clock: ReturnType<typeof simulatedClock>,
  running: () => boolean,
  timings: Pick<ClaimLoopDeps, "idleMs" | "maxIdleMs"> = {},
): Promise<void> {
  await runClaimLoop({
    floor: floor.client,
    clusterId: "east",
    tags: [],
    launcher: idleLauncher(),
    now: clock.now,
    sleep: clock.sleep,
    onError: () => undefined,
    running,
    ...timings,
  });
}

function simulatedClock(startMs: number): { now: () => number; sleep: (delayMs: number) => Promise<void>; rests: number[] } {
  let nowMs = startMs;
  const rests: number[] = [];

  return {
    now: () => nowMs,
    sleep: async (delayMs) => {
      rests.push(delayMs);
      nowMs += delayMs;
    },
    rests,
  };
}

describe("claim loop on an idle cluster", () => {
  it("claims a dispatch queued at 300001 ms, after 5 idle minutes, at 305000 ms: 4999 ms later", async () => {
    const queuedAtMs = 300_001;
    const tickLimit = 1_000;
    const clock = simulatedClock(0);
    let claimedAtMs = -1;
    let ticksLeft = tickLimit;
    const floor = fakeFloor({
      claim: () => {
        const isQueued = clock.now() >= queuedAtMs && claimedAtMs < 0;
        claimedAtMs = isQueued ? clock.now() : claimedAtMs;

        return Promise.resolve(isQueued ? [dispatchOf("e1", "v1")] : []);
      },
    });

    await runLoopOnClock(floor, clock, () => claimedAtMs < 0 && ticksLeft-- > 0);

    expect({ queuedAtMs, claimedAtMs, waitedMs: claimedAtMs - queuedAtMs }).toEqual({ queuedAtMs: 300_001, claimedAtMs: 305_000, waitedMs: 4_999 });
  });

  it("logs alive at 0 and 60000 ms only across 13 empty claims 5000 ms apart", async () => {
    const clock = simulatedClock(0);
    const aliveLogs: { atMs: number; line: string }[] = [];
    let ticksLeft = 13;
    const logged = vi.spyOn(console, "log").mockImplementation((line: string) => {
      if (line.includes("alive")) aliveLogs.push({ atMs: clock.now(), line });
    });

    try {
      await runLoopOnClock(fakeFloor(), clock, () => ticksLeft-- > 0);
    } finally {
      logged.mockRestore();
    }

    expect(aliveLogs).toEqual([
      { atMs: 0, line: "[cluster-agent] alive, idle, claimed nothing" },
      { atMs: 60_000, line: "[cluster-agent] alive, idle, claimed nothing" },
    ]);
  });
});

describe("claim loop rest with default timings", () => {
  it("rests 5000 ms after each of 10 claims that reject", async () => {
    const rests = await restsAfterClaims(fakeFloor({ claim: vi.fn(() => Promise.reject(new Error("floor unreachable"))) }), 10);

    expect(rests).toEqual(Array<number>(10).fill(5_000));
  });
});

describe("claim loop rest with idleMs given alone", () => {
  it("rests 10000 ms after each of 4 empty claims when idleMs is 10000", async () => {
    const rests = await restsAfterClaims(fakeFloor(), 4, { idleMs: 10_000 });

    expect(rests).toEqual(Array<number>(4).fill(10_000));
  });
});

describe("claim loop rest with a ceiling given", () => {
  it("rests 2000 ms after each of 4 empty claims when maxIdleMs is 2000 under an idleMs of 5000", async () => {
    const rests = await restsAfterClaims(fakeFloor(), 4, { idleMs: 5_000, maxIdleMs: 2_000 });

    expect(rests).toEqual(Array<number>(4).fill(2_000));
  });

  it("rests 5000, 10000, 20000, 20000, 20000 ms after 5 empty claims when maxIdleMs is 20000", async () => {
    const rests = await restsAfterClaims(fakeFloor(), 5, { maxIdleMs: 20_000 });

    expect(rests).toEqual([5_000, 10_000, 20_000, 20_000, 20_000]);
  });

  it("rests 1000, 2000, 4000, 4000, 4000 ms after 5 empty claims when idleMs is 1000 and maxIdleMs is 4000", async () => {
    const rests = await restsAfterClaims(fakeFloor(), 5, { idleMs: 1_000, maxIdleMs: 4_000 });

    expect(rests).toEqual([1_000, 2_000, 4_000, 4_000, 4_000]);
  });

  it("rests 5000, 10000, 0, 5000, 10000 ms when the 3rd of 5 claims finds a dispatch and maxIdleMs is 20000", async () => {
    const claimAnswers = [[], [], [dispatchOf("e1", "v1")], [], []];
    let claimCalls = 0;
    const floor = fakeFloor({ claim: () => Promise.resolve(claimAnswers[claimCalls++] ?? []) });

    const rests = await restsAfterClaims(floor, 5, { maxIdleMs: 20_000 });

    expect(rests).toEqual([5_000, 10_000, 0, 5_000, 10_000]);
  });
});

describe("claim loop rest when the floor answers a claim with something that is not a list", () => {
  it("rests 5000 ms after each of 3 claims answered 200 {} and reports each, launching and acking nothing", async () => {
    const fetchFn = () => Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    const base = fakeFloor();
    const { events } = createFloorClient({ url: "http://floor.test", token: serviceToken("t"), fetchFn });
    const floor = { ...base.client, events: { ...base.client.events, claim: events.claim } };
    const launcher = idleLauncher();
    const clock = simulatedClock(1_000);
    const errors: unknown[] = [];
    let ticksLeft = 3;

    await runClaimLoop({ floor, clusterId: "east", tags: [], launcher, now: clock.now, sleep: clock.sleep, onError: (error) => errors.push(error), running: () => ticksLeft-- > 0 });

    expect({ rests: clock.rests, errors, launches: callsOf(launcher.launch), acks: callsOf(base.ack) }).toEqual({
      rests: [5_000, 5_000, 5_000],
      errors: Array<Error>(3).fill(new Error("the floor answered POST /events/claim with something that is not a list of events")),
      launches: [],
      acks: [],
    });
  });
});
