import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { AgentLauncher } from "./agent-launcher.js";
import { callsOf, claiming, dispatchBrief, dispatchOf, fakeFloor, fakeResources, fakeSecrets, runOneTick } from "./claim-loop.fixtures.js";

describe("claim loop with a launcher", () => {
  it("fails the dispatch with the launch's message and acks nothing when launch rejects with no such cli", async () => {
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e1", "v1")]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief: dispatchBrief } as BriefOutcome)),
    });
    const launcher: AgentLauncher = {
      launch: () => Promise.reject(new Error("no such cli")),
      abort: () => Promise.resolve(),
      ended: () => Promise.resolve([]),
    };

    await runOneTick(floor, { launcher, resources: fakeResources(), secrets: fakeSecrets(), tags: [], sleep: async () => {} });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e1", "no such cli"]],
      acked: [],
    });
  });
});
