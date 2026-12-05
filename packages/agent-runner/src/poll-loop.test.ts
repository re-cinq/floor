import { describe, expect, it } from "vitest";
import { runPollLoop } from "./poll-loop.js";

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
