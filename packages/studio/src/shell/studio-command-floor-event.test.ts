import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, lastChangedState, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";
import { SERVICE_EVENT_COLLECTION } from "../backend/test-run.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const KEYED_EVENT_COLLECTION = SERVICE_EVENT_COLLECTION.map((file) => ({
  ...file,
  text: file.text.replace("  nodes:\n", "  args:\n    ticket:\n      kind: value\n      subject: true\n  nodes:\n"),
}));
const UNKNOWN_RUN = "00000000-0000-4000-8000-000000000000";

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("test.event on the embedded floor", () => {
  it("refuses with the floor's text and keeps the run waiting when the event name is internal.anything", async () => {
    const { client } = await embeddedPage();
    const { run } = await waitingRun(client);

    client.send({ id: "e1", type: "test.event", run, event: "internal.anything", payload: {} });

    expect({ answer: await answerOf(client, "e1"), state: lastChangedState(client) }).toMatchObject({
      answer: "refused: the floor refused POST /events with 403: an internal event is the floor's own to post",
      state: { status: "waiting" },
    });
  }, TEST_TIMEOUT_MS);

  it("refuses with there is no test run when the run id is unknown", async () => {
    const { client } = await embeddedPage();

    client.send({ id: "e1", type: "test.event", run: UNKNOWN_RUN, event: "build.done", payload: {} });

    expect(await answerOf(client, "e1")).toEqual(`refused: there is no test run ${UNKNOWN_RUN}`);
  }, TEST_TIMEOUT_MS);

  it("reads the waiting visit's own id as its floorVisitId", async () => {
    const { client } = await embeddedPage();
    const { run, visit } = await waitingRun(client);

    client.send({ id: "r1", type: "test.read", run });

    expect(await answerOf(client, "r1")).toMatchObject({ visits: [{ id: visit, floorVisitId: visit }] });
  }, TEST_TIMEOUT_MS);

  it("answers the waiting visit and settles the run finished when station_run.reported reports success for it", async () => {
    const { client } = await embeddedPage();
    const { run, visit } = await waitingRun(client);

    client.send({ id: "e1", type: "test.event", run, event: "station_run.reported", payload: { visitId: visit, report: { outcome: "success", produced: {} } } });

    const answer = await answerOf(client, "e1");
    const settled = await stateWithStatusOf(client, "settled");

    expect({ answer, settled }).toMatchObject({ answer: { answered: [visit] }, settled: { status: "settled", ending: { outcome: "finished" } } });
  }, TEST_TIMEOUT_MS);

  it("answers the waiting visit when build.done with status ok is the event its node reports", async () => {
    const { client } = await embeddedPage(KEYED_EVENT_COLLECTION);
    const { run, visit } = await waitingRun(client);

    client.send({ id: "e1", type: "test.event", run, event: "build.done", payload: { status: "ok" } });

    expect(await answerOf(client, "e1")).toEqual({ answered: [visit] });
  }, TEST_TIMEOUT_MS);

  it.each([
    ["carries no runId of its own", () => ({ status: "ok" })],
    ["carries this run's runId", (run: string) => ({ status: "ok", runId: run })],
  ])("settles the run finished when build.done with status ok %s", async (payloadKind, payloadOf) => {
    const { client } = await embeddedPage(KEYED_EVENT_COLLECTION);
    const { run } = await waitingRun(client);

    client.send({ id: "e1", type: "test.event", run, event: "build.done", payload: payloadOf(run) });
    await answerOf(client, "e1");

    expect(await stateWithStatusOf(client, "settled")).toMatchObject({ status: "settled", ending: { outcome: "finished" } });
  }, TEST_TIMEOUT_MS);
});
