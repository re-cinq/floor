import { describe, expect, it } from "vitest";
import type { LineBody, NeedSpec, StationBody } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { DispatcherScene, WORK_STATION } from "./dispatcher.fixtures.js";

const { server, deps } = setupTestServer();
const { tickUntilIdle, postedThenHandled } = new DispatcherScene(deps);
const DRAFT: NeedSpec = { name: "draft", kind: "value" };
const MAKER: StationBody = { ...WORK_STATION, outcomes: ["success", "failed"], produces: [{ name: "draft", kind: "value" }] };
const PERSON: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

async function acceptedThenRun(stations: Record<string, StationBody>, reports: [string, object][], line = threeNodeLine("middle")) {
  for (const [id, body] of Object.entries(stations)) await put(`/stations/${id}`, body);
  const checked = await put("/assembly-lines/checked", line);
  const { run } = await deps().runs.start({ lineId: "checked", repo: "r", startItems: {} });

  for (const [nodeId, report] of reports) await reported(run.id, nodeId, report);
  await tickUntilIdle();
  const settled = await deps().runs.get(run.id);

  return { checked, outcome: settled!.outcome, reason: settled!.reason };
}

function threeNodeLine(middle: string): LineBody {
  return {
    entry: "make",
    exit: "done",
    args: {},
    nodes: [{ id: "make", station: "maker" }, { id: "approve", station: middle }, { id: "use", station: "user" }, { id: "done" }],
    edges: [
      { from: "make", to: "approve", on: "always" },
      { from: "approve", to: "use", on: "always" },
      { from: "use", to: "done", on: "always" },
    ],
  };
}

function fannedLine(): LineBody {
  const [make, approve, use, done] = threeNodeLine("middle").nodes;

  return {
    ...threeNodeLine("middle"),
    nodes: [{ ...make!, fanout: { over: "sections", to: "approve" } }, approve!, use!, done!],
    edges: [
      { from: "make", to: "approve", on: "success" },
      { from: "approve", to: "use", on: "always" },
      { from: "use", to: "done", on: "always" },
    ],
  };
}

async function put(url: string, payload: object): Promise<number> {
  const response = await injectJson(server(), { method: "PUT", url, headers: authHeaders(), payload });

  return response.statusCode;
}

async function reported(runId: string, nodeId: string, report: object): Promise<void> {
  await tickUntilIdle();
  const visits = await deps().runs.visits(runId);
  const open = visits.find((visit) => visit.nodeId === nodeId);

  await postedThenHandled("station_run.reported", { visitId: open!.id, report });
}

describe("Dispatcher: a run of a line the check accepted", () => {
  it('settles as error at "use" when "make" reported failed without its "draft"', async () => {
    const stations = { maker: MAKER, middle: WORK_STATION, user: { ...WORK_STATION, needs: [DRAFT] } };

    const ran = await acceptedThenRun(stations, [["make", { outcome: "failed" }], ["approve", { outcome: "success" }]]);

    expect(ran).toEqual({ checked: 200, outcome: "error", reason: 'node "use": missing required need(s) draft' });
  });

  it('settles as error at "use" when nothing produced the fresh "draft" after the person at "approve"', async () => {
    const stations = { maker: MAKER, middle: PERSON, user: { ...WORK_STATION, needs: [{ ...DRAFT, fresh: true }] } };

    const ran = await acceptedThenRun(stations, [["make", { outcome: "success", produced: { draft: "v1" } }], ["approve", { outcome: "success" }]]);

    expect(ran).toEqual({ checked: 200, outcome: "error", reason: 'node "use": missing required need(s) draft (not produced since a person last acted)' });
  });

  it('settles as error at "use" when "make" listed no "sections", so no branch of "approve" produced its "draft"', async () => {
    const lister: StationBody = { ...WORK_STATION, outcomes: ["success"], produces: [{ name: "sections", kind: "value" }] };
    const stations = { maker: lister, middle: { ...MAKER, needs: [{ name: "item", kind: "value" as const }] }, user: { ...WORK_STATION, needs: [DRAFT] } };

    const ran = await acceptedThenRun(stations, [["make", { outcome: "success", produced: { sections: "[]" } }]], fannedLine());

    expect(ran).toEqual({ checked: 200, outcome: "error", reason: 'node "use": missing required need(s) draft' });
  });
});
