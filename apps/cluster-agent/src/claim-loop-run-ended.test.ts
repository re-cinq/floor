import { describe, expect, it, vi } from "vitest";
import type { FloorEventView } from "@re-cinq/floor-client";
import { callsOf, dispatchOf, fakeFloor } from "@floor/agent-runner/testing";
import { fakeResources, fakeSecrets, runKubeLoop } from "./claim-loop.fixtures.js";

const abort = dispatchOf("abort-1", "v1", "station_run.abort");
const dispatch = dispatchOf("e1", "v1");

describe("runClaimLoop: a dispatch that arrives after its run ended", () => {
  it.each([
    { order: "a tick after v1's abort", ticks: [[abort], [dispatch]] },
    { order: "in the same tick as v1's abort", ticks: [[abort, dispatch]] },
    { order: "a tick before v1's abort", ticks: [[dispatch], [abort]] },
  ])("creates no Agent and writes no key for a dispatch of v1 claimed $order, and acks it, deleting v1 once for the abort and once for the dispatch", async ({ ticks }) => {
    const claim = vi.fn<() => Promise<FloorEventView[]>>().mockResolvedValue([]);
    ticks.forEach((events) => claim.mockResolvedValueOnce(events));
    const floor = fakeFloor({ claim, brief: vi.fn(() => Promise.resolve({ kind: "reported" as const })) });
    const resources = fakeResources();
    const secrets = fakeSecrets();
    let ticked = 0;

    await runKubeLoop({
      clusterId: "east",
      floor: floor.client,
      resources,
      secrets,
      tags: [],
      sleep: async () => {
        ticked += 1;
      },
      running: () => ticked < ticks.length,
    });

    expect({
      applied: callsOf(resources.apply),
      keysWritten: callsOf(secrets.setKey),
      deleted: callsOf(resources.delete),
      acked: callsOf(floor.ack).map(([id]) => id).sort(),
      failed: callsOf(floor.fail),
    }).toEqual({
      applied: [],
      keysWritten: [],
      deleted: [["floor-v1"], ["floor-v1"]],
      acked: ["abort-1", "e1"],
      failed: [],
    });
  });
});
