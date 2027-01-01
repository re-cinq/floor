import { describe, expect, it } from "vitest";
import { tickDispatcherUntilIdle } from "../test-fixtures.js";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps } = setupTestServer();

const MARKER_CYCLE_BODY = {
  id: "marker-cycle",
  entry: "m1",
  exit: "done",
  args: {},
  nodes: [{ id: "m1" }, { id: "m2" }, { id: "done" }],
  edges: [
    { from: "m1", to: "m2", on: "success" },
    { from: "m2", to: "m1", on: "success" },
    { from: "m1", to: "done", on: "failed" },
  ],
};

const WANTS_FAILURE_STATION = {
  id: "fix",
  kind: "service",
  outcomes: ["success"],
  needs: [
    { name: "previous_error", kind: "value" },
    { name: "previous_failures", kind: "value" },
  ],
  produces: [],
};

const WANTS_FAILURE_BODY = {
  id: "wants-failure",
  entry: "fix",
  exit: "done",
  args: {},
  nodes: [{ id: "fix", station: "fix" }, { id: "done" }],
  edges: [{ from: "fix", to: "done", on: "always" }],
};

function post<T>(url: string, payload: object) {
  return injectJson<T>(server(), { method: "POST", url, headers: authHeaders(), payload });
}

describe("POST /assembly-lines with a line whose run can only end as error", () => {
  it('returns 400 for the marker cycle "m1", "m2" and stores nothing', async () => {
    const refused = await post<{ errors?: string[] }>("/assembly-lines", MARKER_CYCLE_BODY);
    const stored = await injectJson(server(), { method: "GET", url: "/assembly-lines/marker-cycle", headers: authHeaders() });

    expect({ status: refused.statusCode, errors: refused.result.errors, stored: stored.statusCode }).toEqual({
      status: 400,
      errors: ['cycle through "m1", "m2" has no iteration_max, no unattended_max and no human node'],
      stored: 404,
    });
  });
});

describe("a run of a line whose entry requires previous_error and previous_failures", () => {
  it("opens the visit of fix and keeps running", async () => {
    await post("/stations", WANTS_FAILURE_STATION);
    const put = await post("/assembly-lines", WANTS_FAILURE_BODY);
    const started = await post<{ run: { id: string } }>("/assembly-lines/wants-failure/start", { repo: "r", startItems: {} });

    await tickDispatcherUntilIdle(deps());
    const { id } = started.result.run;
    const run = await deps().runs.get(id);
    const visits = await deps().runs.visits(run!.id);

    expect({ put: put.statusCode, outcome: run!.outcome, reason: run!.reason, opened: visits.map((visit) => visit.nodeId) }).toEqual({
      put: 201,
      outcome: null,
      reason: null,
      opened: ["fix"],
    });
  });
});
