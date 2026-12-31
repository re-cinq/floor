import { describe, expect, it } from "vitest";
import type { LineBody } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { DispatcherScene } from "./dispatcher.fixtures.js";

const { server, loop, deps } = setupTestServer();
const { startLine } = new DispatcherScene(deps);

const CHECKED_LINE: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [
    { id: "work", station: "work" },
    { id: "check", station: "check" },
    { id: "done" },
  ],
  edges: [
    { from: "work", to: "check", on: "success" },
    { from: "check", to: "done", on: "success" },
  ],
};

describe("FloorLoop: a report queued when its run is cancelled", () => {
  async function reportedThenCancelledThenLooped() {
    const runId = await startLine(CHECKED_LINE);

    await loop().pass();
    const [work] = await deps().runs.visits(runId);

    await injectJson(server(), {
      method: "POST",
      url: "/events",
      headers: authHeaders(),
      payload: { name: "station_run.reported", payload: { visitId: work!.id, report: { outcome: "success" } }, dedupeKey: `station_run.reported:${work!.id}` },
    });
    await deps().runs.cancel(runId, "not needed");
    await loop().pass();

    return runId;
  }

  it("writes success on work, leaving the run cancelled and check unopened", async () => {
    const runId = await reportedThenCancelledThenLooped();
    const [run, visits] = await Promise.all([deps().runs.get(runId), deps().runs.visits(runId)]);

    expect({ outcome: run!.outcome, visits: visits.map(({ nodeId, report }) => ({ nodeId, report })) }).toEqual({
      outcome: "cancelled",
      visits: [{ nodeId: "work", report: { outcome: "success" } }],
    });
  });
});
