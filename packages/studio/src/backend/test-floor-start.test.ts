import { startRunSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { afterEach, describe, expect, it } from "vitest";
import { SERVICE_TOKEN, WAITING_VISIT_ID, answerOf, errorsOf, floorHarness, knownVisits, postWith, run, visitTokenOf, visitsChangingTo, visitsOfStoppedRun, waitingVisit } from "./test-floor.fixtures.js";

describe("test floor POST /assembly-lines/{id}/start", () => {
  const harness = floorHarness();

  afterEach(async () => {
    await harness.cleanUp();
  });

  it.each([
    { fault: "no startItems", body: {} },
    { fault: "an item without ref or by", body: { startItems: { topic: { kind: "value" } } } },
  ])("answers 400 invalid start request to a body with $fault", async ({ body }) => {
    const floor = await harness.start({ visits: knownVisits });
    const response = await postWith(floor.url, "/assembly-lines/service-line/start", await visitTokenOf(floor), body);

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: "invalid start request", errors: errorsOf(startRunSchema, body) },
    });
  });

  it.each([
    { fault: "a start posted with the service token", tokenOf: async () => SERVICE_TOKEN, body: { startItems: {} }, detail: "the Studio test floor starts a run only from a visit's token" },
    { fault: "a start with an entry posted with a visit's token", tokenOf: visitTokenOf, body: { startItems: {}, entry: "review" }, detail: "the Studio test floor starts a line at its entry" },
  ])("answers 400 to $fault", async ({ tokenOf, body, detail }) => {
    const floor = await harness.start({ visits: knownVisits });
    const response = await postWith(floor.url, "/assembly-lines/service-line/start", await tokenOf(floor), body);

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail },
    });
  });

  it("answers 409 already done to a valid start posted with the token of an ended visit", async () => {
    const ending = visitsChangingTo(knownVisits, visitsOfStoppedRun(run, waitingVisit));
    const floor = await harness.start({ visits: ending.visits });
    const own = await visitTokenOf(floor);
    ending.change();
    const response = await postWith(floor.url, "/assembly-lines/service-line/start", own, { startItems: {} });

    expect(await answerOf(response)).toEqual({
      status: 409,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Conflict", status: 409, detail: `station run "${WAITING_VISIT_ID}" is already done, so it starts no run` },
    });
  });

  it("answers 404 no station run to a valid start posted with the token of a forgotten visit", async () => {
    const forgetting = visitsChangingTo(knownVisits, { visitOf: () => undefined });
    const floor = await harness.start({ visits: forgetting.visits });
    const own = await visitTokenOf(floor);
    forgetting.change();
    const response = await postWith(floor.url, "/assembly-lines/service-line/start", own, { startItems: {} });

    expect(await answerOf(response)).toEqual({
      status: 404,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Not Found", status: 404, detail: `no station run "${WAITING_VISIT_ID}"` },
    });
  });
});
