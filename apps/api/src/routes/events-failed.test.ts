import { describe, expect, it } from "vitest";
import type { LineBody, LineEdge, StationBody } from "@floor/store";
import { postReport } from "../report-fixtures.js";
import { setupTestServer } from "../test-server.js";

const { server, deps, loop } = setupTestServer();

const REVIEW_STATION: StationBody = { kind: "human", outcomes: ["approved"], needs: [], produces: [{ name: "notes", kind: "value" }] };

async function reported(outcome: string | string[], edges: LineEdge[] = []) {
  await deps().definitions.put("station", "review", REVIEW_STATION);
  await deps().definitions.put("line", "review", reviewLine(edges));
  const { run } = await deps().runs.start({ lineId: "review", repo: "r", startItems: {} });

  await loop().pass();
  const [open] = await deps().runs.visits(run.id);
  const posted = await postReport(server(), open!.id, { visitId: open!.id, report: { outcome, error: "GitHub said no" } });

  await loop().pass();
  const visits = await deps().runs.visits(run.id);

  return { posted, report: visits[0]!.report, walked: visits.map((visit) => visit.nodeId), settled: (await deps().runs.get(run.id))!.outcome };
}

function reviewLine(edges: LineEdge[]): LineBody {
  return {
    entry: "review",
    exit: "done",
    args: {},
    nodes: [{ id: "review", station: "review" }, { id: "mend", station: "review" }, { id: "done" }],
    edges: [{ from: "review", to: "done", on: "approved" }, { from: "mend", to: "done", on: "approved" }, ...edges],
  };
}

describe("POST /events, a station listing only approved", () => {
  it("answers 400 and queues nothing for a report of outcome changes_requested", async () => {
    const { posted } = await reported("changes_requested");

    expect(posted).toMatchObject({ status: 400, body: { detail: "review cannot report changes_requested: its station review has the outcomes approved" }, queued: [] });
  });

  it("answers 400 and queues nothing for a report of the two outcomes approved and failed", async () => {
    const { posted } = await reported(["approved", "failed"]);

    expect(posted).toMatchObject({ status: 400, body: { detail: "station_run.reported: report.outcome: Invalid input: expected string, received array" }, queued: [] });
  });

  it.each<{ edge: string; edges: LineEdge[]; walked: string[]; settled: string | null }>([
    { edge: "the failed edge to mend", edges: [{ from: "review", to: "mend", on: "failed" }], walked: ["review", "mend"], settled: null },
    { edge: "the always edge to mend", edges: [{ from: "review", to: "mend", on: "always" }], walked: ["review", "mend"], settled: null },
    { edge: "no edge, settling the run as error", edges: [], walked: ["review"], settled: "error" },
  ])("answers 201 to a report of failed and takes $edge", async ({ edges, walked, settled }) => {
    const { posted, ...after } = await reported("failed", edges);

    expect({ status: posted.status, ...after }).toEqual({ status: 201, report: { outcome: "failed", error: "GitHub said no" }, walked, settled });
  });
});
