import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { AgentLauncher } from "./agent-launcher.js";
import { runClaimLoop } from "./claim-loop.js";
import { callsOf, claiming, dispatchBrief, dispatchOf, fakeFloor, runLauncherLoop } from "./testing.js";

function idleLauncher(overrides: Partial<AgentLauncher> = {}): AgentLauncher {
  return { name: "idle", launch: vi.fn(() => Promise.resolve()), abort: vi.fn(() => Promise.resolve()), ended: () => Promise.resolve([]), ...overrides };
}

describe("claim loop surviving a floor that fails", () => {
  it("calls onError with the register's error and registers again on the next tick when register rejects", async () => {
    const unreachable = new Error("floor unreachable");
    const register = vi.fn().mockRejectedValueOnce(unreachable).mockResolvedValue(undefined);
    const floor = fakeFloor({ register });
    const errors: unknown[] = [];
    let ticksLeft = 2;

    await runClaimLoop({
      floor: floor.client,
      clusterId: "east",
      tags: [],
      launcher: idleLauncher(),
      now: () => 1_000,
      onError: (error) => errors.push(error),
      sleep: () => Promise.resolve(),
      running: () => ticksLeft-- > 0,
    });

    expect({ errors, registers: callsOf(register).length, claims: callsOf(floor.claim).length }).toEqual({
      errors: [unreachable],
      registers: 2,
      claims: 2,
    });
  });

  it("calls onError with the claim's error and launches nothing when the claim rejects", async () => {
    const unreachable = new Error("claim refused");
    const floor = fakeFloor({ claim: vi.fn(() => Promise.reject(unreachable)) });
    const launcher = idleLauncher();
    const errors: unknown[] = [];

    await runLauncherLoop(floor, { launcher, onError: (error) => errors.push(error) });

    expect({
      errors,
      launched: callsOf(launcher.launch),
      aborted: callsOf(launcher.abort),
      acked: callsOf(floor.ack),
      failed: callsOf(floor.fail),
    }).toEqual({ errors: [unreachable], launched: [], aborted: [], acked: [], failed: [] });
  });

  it("returns normally, records the error outcome and fails e1 with the launcher's message when launch and fail both reject", async () => {
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e1", "v1")]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief: dispatchBrief } as BriefOutcome)),
      fail: vi.fn(() => Promise.reject(new Error("floor down"))),
    });
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);

    try {
      await runLauncherLoop(floor, { launcher: idleLauncher({ launch: () => Promise.reject(new Error("no such cli")) }) });

      expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack), liveness: callsOf(logged) }).toEqual({
        failed: [["e1", "no such cli"]],
        acked: [],
        liveness: [["[cluster-agent] alive, claimed 1 (error)"]],
      });
    } finally {
      logged.mockRestore();
    }
  });
});
