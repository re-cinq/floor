import { describe, expect, it } from "vitest";
import { FloorProblem } from "./problem.js";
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

describe("stationRuns.brief", () => {
  it("rejects with the floor's refusal for a brief answered 500, never reading it as run nothing", async () => {
    const problem = { type: "about:blank", title: "Internal Server Error", status: 500, detail: "the store is down" };
    const fetchFn = (async () => new Response(JSON.stringify(problem), { status: 500, headers: { "content-type": "application/problem+json" } })) as unknown as typeof fetch;
    const floor = reach("http://floor.test", serviceToken("service-token"), { fetchFn });

    await expect(stationRunsApi(floor).brief("v1")).rejects.toThrow(new FloorProblem(problem, { method: "GET", path: "/station-runs/v1/brief" }));
  });

  it("rejects for a brief the floor could not be reached for, never reading it as run nothing", async () => {
    const fetchFn = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const floor = reach("http://floor.test", serviceToken("service-token"), { fetchFn });

    await expect(stationRunsApi(floor).brief("v1")).rejects.toThrow(new TypeError("fetch failed"));
  });
});
