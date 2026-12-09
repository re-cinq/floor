import type { AgentLauncher, EndedAgent, LaunchersByVendorOptions } from "@floor/agent-runner";
import { vendors } from "@floor/agent-runner";
import { describe, expectTypeOf, it } from "vitest";
import type { Launchers, StudioAgentLauncher, StudioEndedAgent, StudioVendor } from "./agent-launcher-types.js";

describe("Studio launcher types", () => {
  it("accepts an agent-runner launcher as a Studio launcher", () => {
    expectTypeOf<AgentLauncher>().toExtend<StudioAgentLauncher>();
  });

  it("hands a Studio launcher to the agent-runner as its own", () => {
    expectTypeOf<StudioAgentLauncher>().toExtend<AgentLauncher>();
  });

  it("matches the ended agent of the agent-runner", () => {
    expectTypeOf<StudioEndedAgent>().toEqualTypeOf<EndedAgent>();
  });

  it("matches the launchers by vendor of the agent-runner", () => {
    expectTypeOf<Launchers>().toEqualTypeOf<LaunchersByVendorOptions["byVendor"]>();
  });

  it("names the vendors the agent-runner knows", () => {
    expectTypeOf<StudioVendor>().toEqualTypeOf<(typeof vendors)[number]>();
  });
});
