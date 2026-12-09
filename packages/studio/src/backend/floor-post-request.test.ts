import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeServer, LOOPBACK, listenOnLoopback } from "../shell/loopback-server.js";
import { SERVICE_TOKEN, startAgentRun, startFloorIn, visitsOf } from "./embedded-floor.fixtures.js";
import type { EmbeddedFloor } from "./embedded-floor.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

describe("floor.post", () => {
  let scratch = "";
  let floor: EmbeddedFloor;
  let runId = "";
  let openVisitId = "";

  beforeAll(async () => {
    scratch = mkdtempSync(join(tmpdir(), "floor-post-request-"));
    floor = await startFloorIn(join(scratch, "state"));
    runId = await startAgentRun(floor);
    openVisitId = await vi.waitFor(async () => {
      const [open] = await visitsOf(floor, runId);
      enforce(open, "no visit is open yet");

      return open!.id;
    });
  });

  afterAll(async () => {
    await floor.stop();
    rmSync(scratch, { recursive: true, force: true });
  });

  const postAnswer = (id: string, text: string, url: string = floor.url) =>
    answerFrame(JSON.stringify({ id, type: "floor.post", text }), { ...IDLE_CONTEXT, floorConnection: { url, token: SERVICE_TOKEN } });

  const reportText = (outcome: string) => JSON.stringify({ name: "station_run.reported", runId, payload: { visitId: openVisitId, report: { outcome } } });

  it("answers 400 with the floor's problem when the report's outcome is undeclared", async () => {
    expect(await postAnswer("p3", reportText("bogus"))).toMatchObject({ id: "p3", type: "result", result: { status: 400, body: expect.stringContaining("cannot report bogus") } });
  });

  it("answers 201 when floor.post sends a success report for the claimed build visit", async () => {
    expect(await postAnswer("p1", reportText("success"))).toMatchObject({ id: "p1", type: "result", result: { status: 201 } });
  });

  it("refuses with the test floor is not running when the context has no floor connection", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "p2", type: "floor.post", text: "{}" }), IDLE_CONTEXT);

    expect(answer).toEqual({ id: "p2", type: "refused", reason: "the test floor is not running" });
  });

  it("answers a 400 invalid JSON result when the text is not JSON", async () => {
    expect(await postAnswer("p4", "{not json")).toMatchObject({ id: "p4", type: "result", result: { status: 400, body: expect.stringContaining("Invalid request payload JSON format") } });
  });

  it("refuses naming the floor's url when nothing listens there", async () => {
    const closing = await startFloorIn(join(scratch, "closing-state"));
    const closedUrl = closing.url;
    await closing.stop();

    expect(await postAnswer("p6", "{}", closedUrl)).toEqual({ id: "p6", type: "refused", reason: `cannot reach the test floor at ${closedUrl}: fetch failed` });
  });

  it("refuses with the abort message when the floor accepts the connection and never answers", async () => {
    const silentFloor = createServer();
    const silentUrl = `http://${LOOPBACK}:${await listenOnLoopback(silentFloor, 0)}`;

    const answer = await answerFrame(JSON.stringify({ id: "p7", type: "floor.post", text: "{}" }), { ...IDLE_CONTEXT, floorConnection: { url: silentUrl, token: SERVICE_TOKEN, timeoutMs: 50 } });
    await closeServer(silentFloor);

    expect(answer).toEqual({ id: "p7", type: "refused", reason: `cannot reach the test floor at ${silentUrl}: The operation was aborted due to timeout` });
  }, 1000);

  it("refuses the frame when its text is not a string", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "p5", type: "floor.post", text: 5 }), IDLE_CONTEXT);

    expect(answer).toMatchObject({ id: "p5", type: "refused", reason: expect.stringContaining("text") });
  });
});
