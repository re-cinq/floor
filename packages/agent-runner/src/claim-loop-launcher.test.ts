import { describe, expect, it, vi } from "vitest";
import type { BriefOutcome } from "@re-cinq/floor-client";
import type { AgentDefinitionBody, AgentRecipes, FloorEventView } from "@re-cinq/floor-contracts";
import type { RecipeHolder } from "./recipe-holder.js";
import type { AgentLauncher, EndedAgent } from "./agent-launcher.js";
import type { EndedVisits } from "./claim-loop.js";
import { callsOf, claiming, dispatchBrief, dispatchOf, fakeFloor, runLauncherLoop } from "./testing.js";

function launcherThat(launch: AgentLauncher["launch"]): AgentLauncher {
  return { name: "scripted", launch, abort: () => Promise.resolve(), ended: () => Promise.resolve([]) };
}

describe("claim loop with a launcher", () => {
  it("fails the dispatch with the launch's message and acks nothing when launch rejects with no such cli", async () => {
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e1", "v1")]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief: dispatchBrief } as BriefOutcome)),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.reject(new Error("no such cli"))) });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e1", "no such cli", undefined, "east"]],
      acked: [],
    });
  });

  it("fails the dispatch with boom and acks nothing when launch rejects with the plain string boom", async () => {
    const floor = fakeFloor({
      claim: claiming([dispatchOf("e7", "v7")]),
      brief: vi.fn(() => Promise.resolve({ kind: "brief", brief: dispatchBrief } as BriefOutcome)),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.reject("boom")) });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e7", "boom", undefined, "east"]],
      acked: [],
    });
  });

  it("fails the abort with the launcher's message and acks nothing when abort rejects with no such agent", async () => {
    const floor = fakeFloor({ claim: claiming([dispatchOf("e3", "v3", "station_run.abort")]) });
    const launcher: AgentLauncher = { ...launcherThat(() => Promise.resolve()), abort: () => Promise.reject(new Error("no such agent")) };

    await runLauncherLoop(floor, { launcher });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e3", "no such agent", undefined, "east"]],
      acked: [],
    });
  });

  it("fails an agent_definition.changed event saying this cluster holds no recipes and acks nothing when the loop has no recipe group", async () => {
    const floor = fakeFloor({
      claim: claiming([{ id: "e2", name: "agent_definition.changed", payload: { id: "def-1" } } as unknown as FloorEventView]),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.resolve()) });

    expect({ failed: callsOf(floor.fail), acked: callsOf(floor.ack) }).toEqual({
      failed: [["e2", "this cluster holds no recipes", undefined, "east"]],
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

    expect({ acked: callsOf(floor.ack), errors }).toEqual({ acked: [["e4", undefined, "east"]], errors: [] });
  });

  it("fails visit v9 with token tok-9 when its Failed agent, given by visit id, ended ten minutes ago", async () => {
    const failEnded = vi.fn<EndedVisits["failEnded"]>(() => Promise.resolve("failed"));
    const endedAgent = { visitId: "v9", phase: "Failed", completedAt: "2026-11-28T11:50:00Z", token: () => Promise.resolve("tok-9") } satisfies EndedAgent;
    const launcher: AgentLauncher = { ...launcherThat(() => Promise.resolve()), ended: () => Promise.resolve([endedAgent]) };

    await runLauncherLoop(fakeFloor(), { launcher, endedVisits: { failEnded }, now: () => Date.parse("2026-11-28T12:00:00Z") });

    expect(callsOf(failEnded)[0]?.[0]).toMatchObject({ visitId: "v9", token: "tok-9", reason: "the agent ended (Failed) and its report never arrived" });
  });

  it("fails Failed agents with reason DeadlineExceeded and exit code 137, with BackoffLimitExceeded only, with exit code 137 only, and with neither, each with what it has", async () => {
    const failEnded = vi.fn<EndedVisits["failEnded"]>(() => Promise.resolve("failed"));
    const endedAt = "2026-11-28T11:50:00Z";
    const failed = (visitId: string, cause: Partial<EndedAgent>): EndedAgent => ({ visitId, phase: "Failed", completedAt: endedAt, token: () => Promise.resolve(`tok-${visitId}`), ...cause });
    const endedAgents = [
      failed("both", { failureReason: "DeadlineExceeded: Job was active longer than specified deadline", exitCode: 137 }),
      failed("reason", { failureReason: "BackoffLimitExceeded" }),
      failed("code", { exitCode: 137 }),
      failed("neither", { exitCode: 0 }),
    ];
    const launcher: AgentLauncher = { ...launcherThat(() => Promise.resolve()), ended: () => Promise.resolve(endedAgents) };

    await runLauncherLoop(fakeFloor(), { launcher, endedVisits: { failEnded }, now: () => Date.parse("2026-11-28T12:00:00Z") });

    const { calls } = failEnded.mock;

    expect(calls.map(([call]) => call.reason)).toEqual([
      "the agent ended (Failed: DeadlineExceeded: Job was active longer than specified deadline, exit code 137) and its report never arrived",
      "the agent ended (Failed: BackoffLimitExceeded) and its report never arrived",
      "the agent ended (Failed, exit code 137) and its report never arrived",
      "the agent ended (Failed) and its report never arrived",
    ]);
  });

  it("hands the floor's latest recipes of def-1 to the recipe holder and reports the body it holds when agent_definition.changed", async () => {
    const body: AgentDefinitionBody = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } };
    const latest: AgentRecipes<AgentDefinitionBody> = { id: "def-1", hash: "h1", body, floorBaseUrl: "http://floor", recipes: [{ variant: null, settings: body.settings }] };
    const heldBody: AgentDefinitionBody = { settings: { ...body.settings, prompt: "Edited in the cluster." } };
    const hold = vi.fn<RecipeHolder["hold"]>(() => Promise.resolve(heldBody));
    const floor = fakeFloor({
      claim: claiming([{ id: "e5", name: "agent_definition.changed", payload: { id: "def-1" } } as unknown as FloorEventView]),
      recipes: vi.fn(() => Promise.resolve(latest)),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.resolve()), recipes: { hold, sweep: () => Promise.resolve() } });

    expect({ held: callsOf(hold), posted: callsOf(floor.post) }).toEqual({
      held: [[latest]],
      posted: [[{ name: "agent_definition.reported", payload: { clusterId: "east", definitionId: "def-1", body: heldBody } }]],
    });
  });

  it("posts nothing and acks e6 when the recipe holder holds nothing of def-1", async () => {
    const body: AgentDefinitionBody = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } };
    const latest: AgentRecipes<AgentDefinitionBody> = { id: "def-1", hash: "h1", body, floorBaseUrl: "http://floor", recipes: [{ variant: null, settings: body.settings }] };
    const floor = fakeFloor({
      claim: claiming([{ id: "e6", name: "agent_definition.changed", payload: { id: "def-1" } } as unknown as FloorEventView]),
      recipes: vi.fn(() => Promise.resolve(latest)),
    });

    await runLauncherLoop(floor, { launcher: launcherThat(() => Promise.resolve()), recipes: { hold: () => Promise.resolve(null), sweep: () => Promise.resolve() } });

    expect({ posted: callsOf(floor.post), acked: callsOf(floor.ack) }).toEqual({ posted: [], acked: [["e6", undefined, "east"]] });
  });
});
