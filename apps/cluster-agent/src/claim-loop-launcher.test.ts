import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { FloorEventView } from "@re-cinq/floor-contracts";
import type { AgentLauncher } from "./agent-launcher.js";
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
});
