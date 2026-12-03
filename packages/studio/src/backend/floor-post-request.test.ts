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
});
