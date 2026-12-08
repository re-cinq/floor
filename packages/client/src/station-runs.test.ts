import { describe, expect, it } from "vitest";
import { reach } from "./send.js";
import { serviceToken } from "./tokens.js";
import { stationRunsApi } from "./station-runs.js";

const COST = { costUsd: 0.42, durationMs: 9000 };

function floorListing(visits: unknown[]) {
  const fetchFn = (async () => new Response(JSON.stringify({ items: visits }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

  return stationRunsApi(reach("http://floor.test", serviceToken("service-token"), { fetchFn }));
}

describe("stationRuns.list", () => {
  it("hands back each listed visit with the cost the floor answered for it", async () => {
    const visits = await floorListing([{ id: "visit-1", cost: COST }, { id: "visit-2", cost: null }]).list({ run: "run-1" });

    expect(visits.map((visit) => visit.cost)).toEqual([COST, null]);
  });
});
