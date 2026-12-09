import { describe, expect, it } from "vitest";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import type { AgentLauncher, EndedAgent } from "./agent-launcher.js";
import { LaunchersByVendor } from "./launchers-by-vendor.js";
import { dispatchBrief, recordingLauncher } from "./testing.js";
import type { Vendor } from "./vendor.js";

function namedLauncher(name: string): AgentLauncher {
  return { name, launch: () => Promise.resolve(), abort: () => Promise.resolve(), ended: () => Promise.resolve([]) };
}

function recordingPair() {
  const gemini = recordingLauncher("gemini");
  const fallback = recordingLauncher("fallback");
  const pick = ({ launched, aborted }: { launched: string[]; aborted: string[] }) => ({ launched: [...launched], aborted: [...aborted] });

  return {
    launchers: new LaunchersByVendor({ byVendor: { gemini }, fallback }),
    recorded: () => ({ gemini: pick(gemini), fallback: pick(fallback) }),
  };
}

function launcherEnding(name: string, ...agents: EndedAgent[]): AgentLauncher {
  return { ...namedLauncher(name), ended: () => Promise.resolve(agents) };
}

function geminiAndFallback(make: (name: string) => AgentLauncher): LaunchersByVendor {
  return new LaunchersByVendor({ byVendor: { gemini: make("gemini") }, fallback: make("fallback") });
}

function briefOn(model: string): VisitBrief {
  return { ...dispatchBrief, settings: { prompt: "hi", image: "img:1", model } };
}

function endedAgent(visitId: string): EndedAgent {
  return { visitId, phase: "Succeeded", token: () => Promise.resolve(null) };
}

describe("LaunchersByVendor", () => {
  it("throws the vendor list when a key is the non-vendor llama", () => {
    const byVendor = { llama: namedLauncher("llama") } as unknown as Partial<Record<Vendor, AgentLauncher>>;

    expect(() => new LaunchersByVendor({ byVendor, fallback: namedLauncher("fallback") })).toThrow(
      new Error("no vendor llama: vendors are claude, codex, exec, gemini, opencode"),
    );
  });

  it("launches on gemini, not the fallback, for model gemini-2.5-pro", async () => {
    const { launchers, recorded } = recordingPair();

    await launchers.launch("v-1", briefOn("gemini-2.5-pro"));

    expect(recorded()).toEqual({ gemini: { launched: ["v-1"], aborted: [] }, fallback: { launched: [], aborted: [] } });
  });

  it("launches on the fallback for model claude-sonnet-4 when only gemini is registered", async () => {
    const { launchers, recorded } = recordingPair();

    await launchers.launch("v-1", briefOn("claude-sonnet-4"));

    expect(recorded()).toEqual({ gemini: { launched: [], aborted: [] }, fallback: { launched: ["v-1"], aborted: [] } });
  });

  it("launches on the fallback when the brief has no settings", async () => {
    const { launchers, recorded } = recordingPair();

    await launchers.launch("v-1", { ...dispatchBrief, settings: null });

    expect(recorded()).toEqual({ gemini: { launched: [], aborted: [] }, fallback: { launched: ["v-1"], aborted: [] } });
  });

  it("aborts nothing for a visit that was never launched", async () => {
    const { launchers, recorded } = recordingPair();

    await launchers.abort("v-unknown");

    expect(recorded()).toEqual({ gemini: { launched: [], aborted: [] }, fallback: { launched: [], aborted: [] } });
  });

  it.each([
    { title: "aborts on gemini only after a launch on gemini-2.5-pro", aborts: 1 },
    { title: "aborts a visit once when it is aborted twice", aborts: 2 },
  ])("$title", async ({ aborts }) => {
    const { launchers, recorded } = recordingPair();

    await launchers.launch("v-1", briefOn("gemini-2.5-pro"));
    for (let abortCall = 0; abortCall < aborts; abortCall++) await launchers.abort("v-1");

    expect(recorded()).toEqual({ gemini: { launched: ["v-1"], aborted: ["v-1"] }, fallback: { launched: [], aborted: [] } });
  });

  it("lists the ended agents of gemini and the fallback together, gemini first", async () => {
    const geminiAgent = endedAgent("v-gemini");
    const fallbackAgent = endedAgent("v-fallback");
    const launchers = new LaunchersByVendor({
      byVendor: { gemini: launcherEnding("gemini", geminiAgent) },
      fallback: launcherEnding("fallback", fallbackAgent),
    });

    expect(await launchers.ended()).toEqual([geminiAgent, fallbackAgent]);
  });

  it("lists an agent once when one launcher is both the claude launcher and the fallback", async () => {
    const sharedAgent = endedAgent("v-shared");
    const shared = launcherEnding("shared", sharedAgent);
    const launchers = new LaunchersByVendor({ byVendor: { claude: shared }, fallback: shared });

    expect(await launchers.ended()).toEqual([sharedAgent]);
  });

  it.each([
    { model: "gemini-2.5-pro", launcherName: "gemini" },
    { model: "sonnet", launcherName: "fallback" },
  ])("names $launcherName for model $model when only gemini is registered", ({ model, launcherName }) => {
    expect(geminiAndFallback(namedLauncher).nameFor(model)).toEqual(launcherName);
  });
});
