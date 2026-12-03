import { afterEach, describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { floorHarness, knownVisits, SERVICE_TOKEN, WAITING_VISIT_ID } from "./test-floor.fixtures.js";

describe("floor.post", () => {
  const harness = floorHarness();

  afterEach(async () => {
    await harness.cleanUp();
  });

  it("answers 201 when floor.post sends a success report for the claimed build visit", async () => {
    const floor = await harness.start({ visits: knownVisits });
    const text = JSON.stringify({
      name: "station_run.reported",
      payload: { visitId: WAITING_VISIT_ID, worker: "station:publish", report: { outcome: "success" } },
    });

    const answer = await answerFrame(JSON.stringify({ id: "p1", type: "floor.post", text }), { ...IDLE_CONTEXT, floorConnection: { url: floor.url, token: SERVICE_TOKEN } });

    expect(answer).toMatchObject({ id: "p1", type: "result", result: { status: 201 } });
  });

  it("refuses with the test floor is not running when the context has no floor connection", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "p2", type: "floor.post", text: "{}" }), IDLE_CONTEXT);

    expect(answer).toEqual({ id: "p2", type: "refused", reason: "the test floor is not running" });
  });

  it("answers a 400 result carrying the floor's problem when the report's outcome is undeclared", async () => {
    const floor = await harness.start({ visits: knownVisits });
    const text = JSON.stringify({
      name: "station_run.reported",
      payload: { visitId: WAITING_VISIT_ID, worker: "station:publish", report: { outcome: "bogus" } },
    });

    const answer = await answerFrame(JSON.stringify({ id: "p3", type: "floor.post", text }), { ...IDLE_CONTEXT, floorConnection: { url: floor.url, token: SERVICE_TOKEN } });

    expect(answer).toMatchObject({ id: "p3", type: "result", result: { status: 400, body: expect.stringContaining("cannot report bogus") } });
  });

  it("answers a 400 invalid JSON result when the text is not JSON", async () => {
    const floor = await harness.start({ visits: knownVisits });

    const answer = await answerFrame(JSON.stringify({ id: "p4", type: "floor.post", text: "{not json" }), { ...IDLE_CONTEXT, floorConnection: { url: floor.url, token: SERVICE_TOKEN } });

    expect(answer).toMatchObject({ id: "p4", type: "result", result: { status: 400, body: expect.stringContaining("Invalid request payload JSON format") } });
  });

  it("refuses the frame when its text is not a string", async () => {
    const answer = await answerFrame(JSON.stringify({ id: "p5", type: "floor.post", text: 5 }), IDLE_CONTEXT);

    expect(answer).toMatchObject({ id: "p5", type: "refused", reason: expect.stringContaining("text") });
  });
});
