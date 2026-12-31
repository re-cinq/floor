import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { AgentLauncher } from "./agent-launcher.js";
import { callsOf, claiming, dispatchBrief, dispatchOf, fakeFloor, runLauncherLoop, type FakeFloor } from "./testing.js";

function stepsLauncher(steps: string[]): AgentLauncher {
  return {
    name: "stepped",
    launch: (visitId) => Promise.resolve(void steps.push(`launch ${visitId}`)),
    abort: (visitId) => Promise.resolve(void steps.push(`abort ${visitId}`)),
    ended: () => Promise.resolve([]),
  };
}

function floorAnsweringSecondBrief(second: () => Promise<BriefOutcome>): FakeFloor {
  return fakeFloor({
    claim: claiming([dispatchOf("e1", "v1")]),
    brief: vi
      .fn<(visitId: string) => Promise<BriefOutcome>>()
      .mockResolvedValueOnce({ kind: "brief", brief: dispatchBrief })
      .mockImplementationOnce(second),
  });
}

function briefRefusedAfterLaunch(refusal: "reported" | "absent"): FakeFloor {
  return floorAnsweringSecondBrief(() => Promise.resolve({ kind: refusal }));
}

describe("runClaimLoop: the brief asked again after a launch", () => {
  it.each(["reported", "absent"] as const)("aborts v1 after launching it when the brief, answered before the launch, is refused as %s after it, and acks the dispatch", async (refusal) => {
    const steps: string[] = [];
    const floor = briefRefusedAfterLaunch(refusal);

    await runLauncherLoop(floor, { launcher: stepsLauncher(steps) });

    expect({ steps, acked: callsOf(floor.ack), failed: callsOf(floor.fail) }).toEqual({
      steps: ["launch v1", "abort v1"],
      acked: [["e1", undefined, "east"]],
      failed: [],
    });
  });

  it("logs the tick as claimed 1 (settled), not dispatched, when the brief is refused after the launch", async () => {
    const floor = briefRefusedAfterLaunch("reported");
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);

    try {
      await runLauncherLoop(floor, { launcher: stepsLauncher([]) });

      expect(callsOf(logged)).toEqual([["[cluster-agent] alive, claimed 1 (settled)"]]);
    } finally {
      logged.mockRestore();
    }
  });

  it("fails the dispatch of v1 without aborting it when the second ask of the brief throws floor unreachable", async () => {
    const steps: string[] = [];
    const floor = floorAnsweringSecondBrief(() => Promise.reject(new Error("floor unreachable")));

    await runLauncherLoop(floor, { launcher: stepsLauncher(steps) });

    expect({ steps, acked: callsOf(floor.ack), failed: callsOf(floor.fail) }).toEqual({
      steps: ["launch v1"],
      acked: [],
      failed: [["e1", "floor unreachable", undefined, "east"]],
    });
  });

  it("fails the dispatch of v1 after aborting it when the abort throws agent api down", async () => {
    const steps: string[] = [];
    const floor = briefRefusedAfterLaunch("reported");
    const launcher: AgentLauncher = {
      ...stepsLauncher(steps),
      abort: (visitId) => {
        steps.push(`abort ${visitId}`);

        return Promise.reject(new Error("agent api down"));
      },
    };

    await runLauncherLoop(floor, { launcher });

    expect({ steps, acked: callsOf(floor.ack), failed: callsOf(floor.fail) }).toEqual({
      steps: ["launch v1", "abort v1"],
      acked: [],
      failed: [["e1", "agent api down", undefined, "east"]],
    });
  });

  it("acks the dispatch of v1 and keeps it launched when the brief is answered both times", async () => {
    const steps: string[] = [];
    const floor = floorAnsweringSecondBrief(() => Promise.resolve({ kind: "brief", brief: dispatchBrief }));

    await runLauncherLoop(floor, { launcher: stepsLauncher(steps) });

    expect({ steps, acked: callsOf(floor.ack), failed: callsOf(floor.fail), asked: callsOf(floor.brief) }).toEqual({
      steps: ["launch v1"],
      acked: [["e1", undefined, "east"]],
      failed: [],
      asked: [["v1"], ["v1"]],
    });
  });
});

describe("runClaimLoop: a dispatch whose brief is refused on the first ask", () => {
  it.each(["reported", "absent"] as const)("aborts v1 without launching it when its brief is refused as %s, and acks the dispatch", async (refusal) => {
    const steps: string[] = [];
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e1", "v1")]),
      brief: vi.fn<(visitId: string) => Promise<BriefOutcome>>().mockResolvedValue({ kind: refusal }),
    });

    await runLauncherLoop(floor, { launcher: stepsLauncher(steps) });

    expect({ steps, acked: callsOf(floor.ack), failed: callsOf(floor.fail) }).toEqual({
      steps: ["abort v1"],
      acked: [["e1", undefined, "east"]],
      failed: [],
    });
  });
});
