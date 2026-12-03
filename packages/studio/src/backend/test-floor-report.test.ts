import { enqueueEventSchema, reportedPayloadSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { answerOf, errorsOf, floorHarness, knownVisits, noVisitAnswer, postWith, RUN_ID, SERVICE_TOKEN, visitsWithSecond, visitTokenOf, WAITING_VISIT_ID } from "./test-floor.fixtures.js";

const postEvent = (url: string, token: string, event: unknown): Promise<Response> => postWith(url, "/events", token, event);

describe("test floor POST /events", () => {
  const harness = floorHarness();

  afterEach(async () => {
    await harness.cleanUp();
  });

  it.each([
    { label: "no name", event: { payload: {} } },
    { label: "no payload", event: { name: "station_run.reported" } },
  ])("answers 400 invalid event to a report with $label", async ({ event }) => {
    const floor = await harness.start();
    const response = await postEvent(floor.url, SERVICE_TOKEN, event);

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: "invalid event", errors: errorsOf(enqueueEventSchema, event) },
    });
  });

  it.each([
    { holder: "a visit token", status: 403, title: "Forbidden", detail: "a visit token may only post station_run.reported", tokenOf: visitTokenOf },
    { holder: "the service token", status: 400, title: "Bad Request", detail: "the Studio test floor takes only station_run.reported at POST /events", tokenOf: async () => SERVICE_TOKEN },
  ])("answers $status to deploy.finished posted with $holder", async ({ status, title, detail, tokenOf }) => {
    const floor = await harness.start({ visits: knownVisits });
    const response = await postEvent(floor.url, await tokenOf(floor), { name: "deploy.finished", payload: {} });

    expect(await answerOf(response)).toEqual({
      status,
      contentType: "application/problem+json",
      body: { type: "about:blank", title, status, detail },
    });
  });

  it.each([
    { other: "a visit the floor knows", visitId: "223e4567-e89b-42d3-a456-426614174000" },
    { other: "a visit nobody knows", visitId: randomUUID() },
  ])("answers 403 to station_run.reported for $other posted with the waiting visit's token", async ({ visitId }) => {
    const floor = await harness.start({ visits: visitsWithSecond(visitId) });
    const response = await postEvent(floor.url, await visitTokenOf(floor), {
      name: "station_run.reported",
      payload: { visitId, worker: "station:shout", report: { outcome: "done" } },
    });

    expect(await answerOf(response)).toEqual({
      status: 403,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Forbidden", status: 403, detail: "a visit token may only post for its own visit" },
    });
  });

  it("answers 404 no visit to station_run.reported for a visitId the floor does not know", async () => {
    const visitId = randomUUID();
    const floor = await harness.start({ visits: knownVisits });
    const response = await postEvent(floor.url, SERVICE_TOKEN, {
      name: "station_run.reported",
      payload: { visitId, worker: "station:shout", report: { outcome: "done" } },
    });

    expect(await answerOf(response)).toEqual(noVisitAnswer(visitId));
  });

  it.each([
    { fault: "a visitId that is not a uuid", payload: { visitId: "001-shout-1", report: { outcome: "done" } } },
    { fault: "an empty outcome", payload: { visitId: randomUUID(), report: { outcome: "" } } },
  ])("answers 400 to station_run.reported with $fault", async ({ payload }) => {
    const floor = await harness.start();
    const response = await postEvent(floor.url, SERVICE_TOKEN, { name: "station_run.reported", payload });

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: `station_run.reported: ${errorsOf(reportedPayloadSchema, payload).join("; ")}` },
    });
  });

  it.each([
    { holder: "the service token", runId: "another-run", tokenOf: async () => SERVICE_TOKEN },
    { holder: "the waiting visit's token", runId: "another-run", tokenOf: visitTokenOf },
    { holder: "the service token", runId: "", tokenOf: async () => SERVICE_TOKEN },
  ])("answers 400 naming the visit's run to station_run.reported for run \"$runId\" posted with $holder", async ({ runId, tokenOf }) => {
    const floor = await harness.start({ visits: knownVisits });
    const response = await postEvent(floor.url, await tokenOf(floor), {
      name: "station_run.reported",
      runId,
      payload: { visitId: WAITING_VISIT_ID, worker: "station:shout", report: { outcome: "done" } },
    });

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: `visit "${WAITING_VISIT_ID}" is in run "${RUN_ID}", not "${runId}"` },
    });
  });

  it.each([
    { report: { outcome: "exploded" }, detail: "publish cannot report exploded: its station publisher has the outcomes success" },
    { report: { outcome: "success", produced: { bogus: "x" } }, detail: "bogus is not an output of station publisher" },
  ])("answers 400 \"$detail\" to station_run.reported for $report", async ({ report, detail }) => {
    const floor = await harness.start({ visits: knownVisits });
    const response = await postEvent(floor.url, SERVICE_TOKEN, {
      name: "station_run.reported",
      payload: { visitId: WAITING_VISIT_ID, worker: "station:shout", report },
    });

    expect(await answerOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail },
    });
  });
});
