import { describe, expect, it } from "vitest";
import { backoffDelay, runPollLoop } from "./poll-loop.js";

describe("backoffDelay", () => {
  it.each([
    [5_000, 0, 60_000, 5_000],
    [5_000, 1, 60_000, 10_000],
    [5_000, 3, 60_000, 40_000],
    [5_000, 4, 60_000, 60_000],
    [5_000, 2_000, 60_000, 60_000],
    [5_000, -1, 60_000, 5_000],
    [5_000, 0, 2_000, 2_000],
    [5_000, 0, 5_000, 5_000],
  ])("rests a %i ms base after %i idle attempts under a %i ms ceiling for %i ms", (baseMs, attempts, maxMs, expected) => {
    expect(backoffDelay(baseMs, attempts, maxMs)).toBe(expected);
  });
});

describe("runPollLoop defaults", () => {
  it("passes 0 idle ticks to every delayFor when isIdle is omitted", async () => {
    const idleTicksSeen: number[] = [];
    let ticksLeft = 3;

    await runPollLoop({
      tick: () => Promise.resolve("nothing"),
      delayFor: (outcome, idleTicks) => {
        void outcome;
        idleTicksSeen.push(idleTicks);

        return 0;
      },
      sleep: () => Promise.resolve(),
      running: () => ticksLeft-- > 0,
    });

    expect(idleTicksSeen).toEqual([0, 0, 0]);
  });

  it("keeps ticking until tick rejects, and rejects with that error, when running is omitted", async () => {
    const failure = new Error("tick failed");
    let ticks = 0;

    const ended = runPollLoop({
      tick: () => (++ticks < 5 ? Promise.resolve(ticks) : Promise.reject(failure)),
      delayFor: () => 0,
      sleep: () => Promise.resolve(),
    });

    await expect(ended.catch((error: unknown) => ({ error, ticks }))).resolves.toEqual({ error: failure, ticks: 5 });
  });
});
