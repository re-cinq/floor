import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { FloorEventView } from "@re-cinq/floor-contracts";
import type { AgentLauncher, EndedAgent } from "./agent-launcher.js";
import type { EndedVisits } from "./claim-loop.js";
import { callsOf, claiming, dispatchBrief, dispatchOf, fakeFloor, runLauncherLoop } from "./claim-loop.fixtures.js";

function launcherThat(launch: AgentLauncher["launch"]): AgentLauncher {
  return { launch, abort: () => Promise.resolve(), ended: () => Promise.resolve([]) };
}

describe("claim loop with a launcher", () => {
  it("fails the dispatch with the launch's message and acks nothing when launch rejects with no such cli", async () => {
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e1", "v1")]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief: dispatchBrief } as BriefOutcome)),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.reject(new Error("no such cli"))) });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e1", "no such cli"]],
      acked: [],
    });
  });

  it("fails the abort with the launcher's message and acks nothing when abort rejects with no such agent", async () => {
    const floor = fakeFloor({ claim: claiming([dispatchOf("e3", "v3", "station_run.abort")]) });
    const launcher: AgentLauncher = { ...launcherThat(() => Promise.resolve()), abort: () => Promise.reject(new Error("no such agent")) };

    await runLauncherLoop(floor, { launcher });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e3", "no such agent"]],
      acked: [],
    });
  });

  it("fails an agent_definition.changed event saying this cluster holds no recipes and acks nothing when the loop has no recipe group", async () => {
    const floor = fakeFloor({
      claim: claiming([{ id: "e2", name: "agent_definition.changed", payload: { id: "def-1" } } as unknown as FloorEventView]),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.resolve()) });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e2", "this cluster holds no recipes"]],
      acked: [],
    });
  });

  it("acks dispatch e4 and reports no error when the loop has a launcher and no recipe group", async () => {
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e4", "v4")]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief: dispatchBrief } as BriefOutcome)),
    });
    const errors: unknown[] = [];

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.resolve()), onError: (error) => errors.push(error) });

    expect({ acked: callsOf(floor.ack), errors }).toEqual({ acked: [["e4"]], errors: [] });
  });

  it("fails visit v9 with token tok-9 when its Failed agent, given by visit id, ended ten minutes ago", async () => {
    const failEnded = vi.fn<EndedVisits["failEnded"]>(() => Promise.resolve("failed"));
    const endedAgent = { visitId: "v9", phase: "Failed", completedAt: "2026-11-28T11:50:00Z", token: () => Promise.resolve("tok-9") } satisfies EndedAgent;
    const launcher: AgentLauncher = { ...launcherThat(() => Promise.resolve()), ended: () => Promise.resolve([endedAgent]) };

    await runLauncherLoop(fakeFloor(), { launcher, endedVisits: { failEnded }, now: () => Date.parse("2026-11-28T12:00:00Z") });

    expect(callsOf(failEnded)[0]?.[0]).toMatchObject({ visitId: "v9", token: "tok-9", reason: "the agent ended (Failed) and its report never arrived" });
  });
});
