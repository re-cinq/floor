import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted } from "./studio-command.fixtures.js";
import { abortedVisitsOn, answerOf, embeddedPage, lastChangedState, settledRun, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const UNKNOWN_RUN = "00000000-0000-4000-8000-000000000000";

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("test.cancel on the embedded floor", () => {
  it("refuses with the floor's text and keeps the run finished when the run has already finished", async () => {
    const { client } = await embeddedPage();
    const { run } = await settledRun(client);

    client.send({ id: "c1", type: "test.cancel", run });

    expect({ answer: await answerOf(client, "c1"), state: lastChangedState(client) }).toMatchObject({
      answer: `refused: the floor refused POST /assembly-runs/${run}/cancel with 400: run "${run}" is already finished`,
      state: { status: "settled", ending: { outcome: "finished" } },
    });
  }, TEST_TIMEOUT_MS);

  it("refuses with there is no test run when the run id is unknown", async () => {
    const { client } = await embeddedPage();

    client.send({ id: "c1", type: "test.cancel", run: UNKNOWN_RUN });

    expect(await answerOf(client, "c1")).toEqual(`refused: there is no test run ${UNKNOWN_RUN}`);
  }, TEST_TIMEOUT_MS);

  it("answers cancelled, settles the run cancelled with no answer offered and queues an abort for the visit when the run is waiting", async () => {
    const { client, floor } = await embeddedPage();
    const { run, visit } = await waitingRun(client);

    client.send({ id: "c1", type: "test.cancel", run });
    const answer = await answerOf(client, "c1");

    expect({ answer, settled: await stateWithStatusOf(client, "settled", run), aborts: await abortedVisitsOn(floor, run) }).toMatchObject({
      answer: { cancelled: run },
      settled: { status: "settled", ending: { outcome: "cancelled" }, actions: {} },
      aborts: [visit],
    });
  }, TEST_TIMEOUT_MS);
});
