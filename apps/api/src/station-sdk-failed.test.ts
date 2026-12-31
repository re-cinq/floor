import { beforeAll, describe, expect, it } from "vitest";
import { defineStation } from "@re-cinq/floor-station";
import { SERVICE_TOKEN, setupTestServer } from "./test-server.js";
import { workStarted } from "./test-fixtures.js";

const { server, deps, loop } = setupTestServer();

let floorUrl = "";

beforeAll(async () => {
  await server().start();
  floorUrl = `http://localhost:${server().info.port}`;
  deps().config.baseUrl = floorUrl;
});

async function thrownAt(message: string) {
  const { runId } = await workStarted(deps());

  await deps().events.enqueue({ name: "station_run.dispatch", payload: { visitId: (await deps().runs.visits(runId))[0]!.id }, tags: ["station:work"], runId });

  const handle = async () => {
    throw new Error(message);
  };

  await defineStation("work", handle, { floorUrl, token: SERVICE_TOKEN, start: false }).once();
  await loop().pass();
  const [visit] = await deps().runs.visits(runId);
  const events = await deps().events.listByRun(runId);
  const dispatch = events.find((event) => event.name === "station_run.dispatch")!;

  return { report: visit!.report, acked: dispatch.ackedAt !== null, dead: dispatch.deadAt !== null };
}

describe("defineStation, serving a station that lists only success", () => {
  it("fails the visit with 'GitHub said no' and acks the dispatch when the function throws it", async () => {
    expect(await thrownAt("GitHub said no")).toEqual({ report: { outcome: "failed", error: "GitHub said no" }, acked: true, dead: false });
  });
});
