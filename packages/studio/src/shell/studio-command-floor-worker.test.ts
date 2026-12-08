import { afterEach, describe, expect, it, vi } from "vitest";
import { call } from "../backend/embedded-floor.fixtures.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { embeddedPage, postReport, stateWithStatusOf, waitingRun, workerOf } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const BUILDER = ["station:builder"];

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("a worker claiming from the embedded floor it printed", () => {
  it("answers 200 with the brief of the waiting service visit of service-line", async () => {
    const page = await embeddedPage();
    const { visit } = await waitingRun(page.client);
    const brief = await call(page.floor, `/station-runs/${visit}/brief`, {}, page.floor.token);

    expect({ status: brief.status, visitId: ((await brief.json()) as { visitId: string }).visitId }).toEqual({ status: 200, visitId: visit });
  }, TEST_TIMEOUT_MS);

  it("hands a worker claiming station:builder the one station_run.dispatch of the waiting service visit", async () => {
    const page = await embeddedPage();
    const { visit } = await waitingRun(page.client);

    expect(await workerOf(page).events.claim({ tags: BUILDER, limit: 10 })).toMatchObject([{ name: "station_run.dispatch", tags: BUILDER, attempts: 0, payload: { visitId: visit } }]);
  }, TEST_TIMEOUT_MS);

  it("sends no frame carrying the service token or the visit token once the worker claimed the visit and reported success", async () => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);
    const worker = workerOf(page);

    await worker.events.claim({ tags: BUILDER, limit: 10 });
    const briefed = await worker.stationRuns.brief(visit);
    const visitToken = briefed.kind === "brief" ? briefed.brief.token : "no brief";

    await postReport(page, visit, { outcome: "success" });
    await stateWithStatusOf(page.client, "settled", run);
    const { frames } = page.client;
    const carrying = (secret: string): string[] => frames.filter((frame) => JSON.stringify(frame).includes(secret)).map((frame) => frame.type);

    expect({ visitToken: visitToken !== "no brief", service: carrying(page.floor.token), visit: carrying(visitToken) }).toEqual({ visitToken: true, service: [], visit: [] });
  }, TEST_TIMEOUT_MS);
});
