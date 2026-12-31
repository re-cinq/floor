import { beforeAll, describe, expect, it } from "vitest";
import { setupTestServer } from "../test-server.js";
import { workStarted } from "../test-fixtures.js";
import { FIXED_NOW, answerTo, caughtUpOn, watch, type Watched } from "./live-fixtures.js";

const ONE_KILOBYTE = 1024;
const { server, deps } = setupTestServer({ live: { viewersPerRun: 2, bufferedBytes: ONE_KILOBYTE } });

const ABNORMAL = 1006;
const LONG_TURN = { kind: "turn" as const, body: { said: "word ".repeat(12_000) }, occurredAt: FIXED_NOW };
const FIFTY_LONG_TURNS = Array.from({ length: 50 }, () => LONG_TURN);
const NOBODY = "11111111-2222-3333-4444-555555555555";

beforeAll(async () => {
  await server().start();
});

async function watchedByTwo(): Promise<{ runId: string; viewers: [Watched, Watched] }> {
  const { runId } = await workStarted(deps());
  const viewers: [Watched, Watched] = [watch({ floor: server(), runId }), watch({ floor: server(), runId })];

  await Promise.all(viewers.map((viewer) => viewer.told("caught_up")));

  return { runId, viewers };
}

async function watchedByTwoAndLeftByOne(): Promise<{ runId: string; second: Watched }> {
  const { runId, viewers: [first, second] } = await watchedByTwo();

  first.socket.close();
  await first.closed;

  return { runId, second };
}

describe("GET /assembly-runs/:id/live, within limits", () => {
  it("closes with 4429 for a third viewer of a run that may have 2", async () => {
    const { runId, viewers } = await watchedByTwo();
    const third = await watch({ floor: server(), runId }).closed;

    viewers.forEach((viewer) => viewer.socket.close());

    expect(third).toBe(4429);
  });

  it("serves 2 of 8 viewers that open together and closes the other 6 with 4429", async () => {
    const { runId } = await workStarted(deps());
    const viewers = Array.from({ length: 8 }, () => watch({ floor: server(), runId }));
    const answers = await Promise.all(viewers.map(answerTo));

    viewers.forEach((viewer) => viewer.socket.close());

    expect(answers.sort()).toEqual(["4429", "4429", "4429", "4429", "4429", "4429", "served", "served"]);
  });

  it("closes with 4429 for a third viewer that names the run of 2 viewers in capitals", async () => {
    const { runId, viewers } = await watchedByTwo();
    const third = watch({ floor: server(), runId: runId.toUpperCase() });
    const answer = await answerTo(third);

    [...viewers, third].forEach((viewer) => viewer.socket.close());

    expect(answer).toBe("4429");
  });

  it("closes with 4404 for each of 3 viewers in turn of a run that does not exist, where 2 may watch", async () => {
    const answers: string[] = [];

    for (let turn = 0; turn < 3; turn++) answers.push(await answerTo(watch({ floor: server(), runId: NOBODY })));

    expect(answers).toEqual(["4404", "4404", "4404"]);
  });

  it("gives the place 1 of 2 viewers left to only 1 of the next 2", async () => {
    const { runId, second } = await watchedByTwoAndLeftByOne();
    const third = watch({ floor: server(), runId });
    const thirdAnswer = await answerTo(third);
    const fourth = watch({ floor: server(), runId });
    const fourthAnswer = await answerTo(fourth);

    [second, third, fourth].forEach((viewer) => viewer.socket.close());

    expect([thirdAnswer, fourthAnswer]).toEqual(["served", "4429"]);
  });

  it("takes a viewer again once another of the run's 2 has left", async () => {
    const { runId, second } = await watchedByTwoAndLeftByOne();
    const third = watch({ floor: server(), runId });
    const caughtUp = await third.told("caught_up");

    [second, third].forEach((viewer) => viewer.socket.close());

    expect(caughtUp).toEqual({ type: "caught_up", seq: 1 });
  });

  it("drops a viewer that reads nothing while its run says 400 long turns", async () => {
    const { visitId, watched } = await caughtUpOn(server(), deps());

    watched.socket.pause();
    for (let batch = 0; batch < 8; batch++) await deps().records.append(visitId, FIFTY_LONG_TURNS);
    watched.socket.resume();

    expect(await watched.closed).toBe(ABNORMAL);
  });
});
