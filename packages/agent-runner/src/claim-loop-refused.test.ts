import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import { LaunchRefused } from "./index.js";
import { callsOf, claiming, dispatchBrief, dispatchOf, fakeFloor, idleLauncher, recordingLauncher, runLauncherLoop, type FakeFloor } from "./testing.js";

const NO_SIGNING_KEY = 'MCP server "search" asks for a gateway token, and this floor has no key to sign one with: set FLOOR_GATEWAY_SIGNING_KEY';
const OLD_SUBSYSTEM = 'station run "v1" names the secret "NPM_TOKEN", and this cluster runs ai-agent-subsystem 0.22.0';
const refused: BriefOutcome = { kind: "refused", reason: NO_SIGNING_KEY };
const briefed: BriefOutcome = { kind: "brief", brief: dispatchBrief };

function floorBriefing(...outcomes: BriefOutcome[]): FakeFloor {
  const brief = vi.fn<(visitId: string) => Promise<BriefOutcome>>();

  outcomes.forEach((outcome) => brief.mockResolvedValueOnce(outcome));

  return fakeFloor({ claim: claiming([dispatchOf("e1", "v1")]), brief });
}

function settledOf(floor: FakeFloor) {
  return { deadLettered: callsOf(floor.deadLetter), acked: callsOf(floor.ack), failed: callsOf(floor.fail) };
}

async function launchRejecting(failure: () => Error) {
  const floor = floorBriefing(briefed, briefed);

  await runLauncherLoop(floor, { launcher: idleLauncher({ launch: () => Promise.reject(failure()) }) });

  return settledOf(floor);
}

describe("runClaimLoop: a dispatch whose brief the floor refuses", () => {
  it.each([
    { when: "before the launch", outcomes: [refused], launched: [] },
    { when: "after the launch", outcomes: [briefed, refused], launched: ["v1"] },
  ])("aborts v1 and dead-letters its dispatch with the reason, with no ack, when refused $when", async ({ outcomes, launched }) => {
    const launcher = recordingLauncher("recording");
    const floor = floorBriefing(...outcomes);

    await runLauncherLoop(floor, { launcher });

    expect({ launched: launcher.launched, aborted: launcher.aborted, ...settledOf(floor) }).toEqual({ launched, aborted: ["v1"], deadLettered: [["e1", NO_SIGNING_KEY, undefined, "east"]], acked: [], failed: [] });
  });
});

describe("runClaimLoop: a launch that fails", () => {
  it("dead-letters the dispatch of v1 with the message of a LaunchRefused", async () => {
    expect(await launchRejecting(() => new LaunchRefused(OLD_SUBSYSTEM))).toEqual({ deadLettered: [["e1", OLD_SUBSYSTEM, undefined, "east"]], acked: [], failed: [] });
  });

  it("fails the dispatch of v1 back when the launch throws apiserver unavailable", async () => {
    expect(await launchRejecting(() => new Error("apiserver unavailable"))).toEqual({ deadLettered: [], acked: [], failed: [["e1", "apiserver unavailable", undefined, "east"]] });
  });
});
