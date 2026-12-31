// The fake floor every claim-loop test file drives the loop with, and one tick of a loop over a given launcher.
import { vi } from "vitest";
import type { AgentLauncher } from "./agent-launcher.js";
import { runClaimLoop, type ClaimLoopDeps } from "./claim-loop.js";
import type { BriefOutcome, FloorClient } from "@re-cinq/floor-client";
import type { AgentDefinitionBody, AgentRecipes, ClusterRegistration, FloorEventView, VisitBrief } from "@re-cinq/floor-contracts";

export interface FakeCalls {
  claim: (claiming: { tags: string[]; limit: number }) => Promise<FloorEventView[]>;
  ack: (eventId: string) => Promise<void>;
  fail: (eventId: string, error: string) => Promise<void>;
  deadLetter: (eventId: string, error: string) => Promise<void>;
  brief: (visitId: string) => Promise<BriefOutcome>;
  recipes: (id: string) => Promise<AgentRecipes<AgentDefinitionBody> | null>;
  post: (event: { name: string; payload: Record<string, unknown> }) => Promise<FloorEventView>;
  register: (id: string, registration: ClusterRegistration) => Promise<void>;
}

export interface FakeFloor extends FakeCalls {
  client: FloorClient;
}

export function fakeFloor(overrides: Partial<FakeCalls> = {}): FakeFloor {
  const calls: FakeCalls = {
    claim: vi.fn(() => Promise.resolve([] as FloorEventView[])),
    ack: vi.fn(() => Promise.resolve()),
    fail: vi.fn(() => Promise.resolve()),
    deadLetter: vi.fn(() => Promise.resolve()),
    brief: vi.fn(() => Promise.resolve({ kind: "absent" } as BriefOutcome)),
    recipes: vi.fn(() => Promise.resolve(null)),
    post: vi.fn(() => Promise.resolve({} as FloorEventView)),
    register: vi.fn(() => Promise.resolve()),
    ...overrides,
  };

  return {
    ...calls,
    client: {
      events: calls,
      stationRuns: { brief: calls.brief },
      agentDefinitions: { recipes: calls.recipes },
      clusters: { register: calls.register },
    } as unknown as FloorClient,
  };
}

/** A launcher that starts nothing and lists the visit ids it was asked to launch and to abort. */
export function idleLauncher(overrides: Partial<AgentLauncher> = {}): AgentLauncher {
  return { name: "idle", launch: vi.fn(() => Promise.resolve()), abort: vi.fn(() => Promise.resolve()), ended: () => Promise.resolve([]), ...overrides };
}

export function recordingLauncher(name: string): AgentLauncher & { launched: string[]; aborted: string[] } {
  const launched: string[] = [];
  const aborted: string[] = [];

  return {
    name,
    launched,
    aborted,
    launch: (visitId) => Promise.resolve(void launched.push(visitId)),
    abort: (visitId) => Promise.resolve(void aborted.push(visitId)),
    ended: () => Promise.resolve([]),
  };
}

export function callsOf(spied: unknown): unknown[][] {
  return (spied as { mock: { calls: unknown[][] } }).mock.calls;
}

export function claiming(events: FloorEventView[]): FakeCalls["claim"] {
  return vi.fn(() => Promise.resolve(events));
}

export function dispatchOf(id: string, visitId: string, name = "station_run.dispatch"): FloorEventView {
  return { id, name, payload: { visitId } } as unknown as FloorEventView;
}

export const dispatchBrief: VisitBrief = {
  visitId: "v1",
  runId: "run-1",
  lineId: "code-review",
  nodeId: "review",
  floorBaseUrl: "http://host.minikube.internal:8080",
  token: "visit-token-abc",
  deadlineMinutes: 20,
  settings: { prompt: "hi", image: "img:1" },
  needs: [],
  produces: [],
  conversation: { mode: "new", save: false },
  iteration: 1,
};

/** One tick of a loop with the given launcher and no recipes, so nothing of Kubernetes is built. */
export async function runLauncherLoop(floor: FakeFloor, rest: Omit<ClaimLoopDeps, "floor" | "clusterId" | "tags" | "sleep" | "running"> & { tags?: string[] }): Promise<void> {
  await runClaimLoop({ clusterId: "east", tags: [], ...rest, floor: floor.client, ...oneTickOnly() });
}

// A loop that runs one tick and stops when it first rests.
export function oneTickOnly(): Pick<ClaimLoopDeps, "sleep" | "running"> {
  let ticks = 0;

  return {
    sleep: async () => {
      ticks += 1;
    },
    running: () => ticks === 0,
  };
}
