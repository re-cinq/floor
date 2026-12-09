import { afterEach, describe, expect, it, vi } from "vitest";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { FloorClient } from "@re-cinq/floor-client";
import type { LineBody, StationBody } from "@re-cinq/floor-contracts";
import { postJson, reportOpenVisit, SERVICE_TOKEN } from "./embedded-floor.fixtures.js";
import { floorClientOf } from "./floor-client.js";
import { cleanUpFloors, startedWatch, startTempFloor, stayQuiet, watching, type Watching } from "./floor-run-watch.fixtures.js";
import type { EmbeddedFloor } from "./embedded-floor.js";
import type { TestLine } from "../test-run/test-line.js";
import type { VisitState } from "../test-run/test-visit.js";

const BUILDER_LINE_BODY: LineBody = { entry: "build", exit: "done", args: {}, nodes: [{ id: "build", station: "builder" }, { id: "done" }], edges: [{ from: "build", to: "done", on: "success" }] };
const BUILDER_STATION_BODY: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };
const builderLine: TestLine = { id: "builder-line", body: BUILDER_LINE_BODY, stations: new Map([["builder", BUILDER_STATION_BODY]]) };
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T/;

interface BuilderRun {
  floor: EmbeddedFloor;
  runId: string;
  client: FloorClient;
}

async function startBuilderRun(): Promise<BuilderRun> {
  const floor = await startTempFloor();
  await postJson(floor, "/stations", { id: "builder", ...BUILDER_STATION_BODY });
  await postJson(floor, "/assembly-lines", { id: "builder-line", ...BUILDER_LINE_BODY });
  const started = await postJson<{ run: { id: string } }>(floor, "/assembly-lines/builder-line/start", { startItems: {} });

  return { floor, runId: started.run.id, client: floorClientOf({ url: floor.url, token: SERVICE_TOKEN }) };
}

function claimBuilderEvent(client: FloorClient) {
  return vi.waitFor(async () => {
    const found = await client.events.claim({ tags: ["station:builder"], limit: 1 });
    enforce(found.length === 1, "the builder's dispatch is not queued yet");

    return found[0];
  });
}

function watchBuilder({ floor, runId }: BuilderRun): Watching {
  return watching(floor, runId, { line: builderLine });
}

function builderVisitOf(watch: Watching): VisitState | undefined {
  const state = watch.states.at(-1);

  return state?.visits[0];
}

describe("watchFloorRun dispatch of a service visit", () => {
  afterEach(cleanUpFloors);

  it("gives the open builder visit the dispatch station:builder with no claimer while no worker has claimed it", async () => {
    const watch = watchBuilder(await startBuilderRun());

    const dispatch = await vi.waitFor(() => {
      const visit = builderVisitOf(watch);
      enforce(visit?.dispatch, "the builder visit has no dispatch yet");

      return visit.dispatch;
    });

    expect(dispatch).toEqual({ tag: "station:builder" });
  });

  it("gives the open builder visit a claimedBy and the time of the claim once a worker claims station:builder", async () => {
    const run = await startBuilderRun();
    await claimBuilderEvent(run.client);
    const watch = watchBuilder(run);

    await vi.waitFor(() => expect(builderVisitOf(watch)).toMatchObject({ dispatch: { tag: "station:builder", claimedBy: expect.any(String), claimedAt: expect.stringMatching(TIMESTAMP) } }));
  });

  it("shows claimedBy on the followed builder visit when a worker claims station:builder with no other run change", async () => {
    const run = await startBuilderRun();
    const watch = watchBuilder(run);
    await vi.waitFor(() => enforce(builderVisitOf(watch)?.dispatch, "the builder visit has no dispatch yet"));

    await claimBuilderEvent(run.client);

    await vi.waitFor(() => expect(builderVisitOf(watch)).toMatchObject({ dispatch: { tag: "station:builder", claimedBy: expect.any(String) } }));
  });

  it("gives the open builder visit gaveUp with the error once the floor dead-letters station:builder", async () => {
    const run = await startBuilderRun();
    const claimed = await claimBuilderEvent(run.client);
    const { events } = run.client;
    await events.deadLetter(claimed.id, "no builder can run this");
    const watch = watchBuilder(run);

    await vi.waitFor(() => expect(builderVisitOf(watch)).toMatchObject({ dispatch: { tag: "station:builder", gaveUp: "no builder can run this" } }));
  });

  it("gives the builder visit no dispatch once it reported", async () => {
    const run = await startBuilderRun();
    await claimBuilderEvent(run.client);
    await reportOpenVisit(run.floor, run.runId);
    const watch = watchBuilder(run);

    const reported = await vi.waitFor(() => {
      const visit = builderVisitOf(watch);
      enforce(visit?.report, "the builder visit has not reported yet");

      return visit;
    });

    expect(reported).not.toHaveProperty("dispatch");
  });

  it("gives an open agent visit no dispatch", async () => {
    const { watch } = await startedWatch();
    await stayQuiet();

    const visit = builderVisitOf(watch);

    expect({ nodeId: visit?.nodeId, hasDispatchKey: visit !== undefined && "dispatch" in visit }).toEqual({ nodeId: "work", hasDispatchKey: false });
  });
});
