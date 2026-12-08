import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted, type recordingClient } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, restartedPage, settledRun, startedRun, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 20000;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Client = ReturnType<typeof recordingClient>;

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

async function listedRuns(client: Client): Promise<unknown> {
  client.send({ id: "l1", type: "test.list" });

  return answerOf(client, "l1");
}

async function waitingRunOf(client: Client, ticket: string): Promise<{ run: string; folder: string }> {
  const { run, folder } = await startedRun(client, emptyWorkspace(), ticket);

  await stateWithStatusOf(client, "waiting", run);

  return { run, folder };
}

describe("test.list on the embedded floor", () => {
  it("answers no runs when none was started", async () => {
    const { client } = await embeddedPage();

    expect(await listedRuns(client)).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it("answers one build answer when the floor run reported it, the floor run listed beside it changing nothing", async () => {
    const { client } = await embeddedPage();
    const { run, visit } = await settledRun(client);

    client.send({ id: "a1", type: "test.answers", line: "service-line", node: "build" });

    expect(await answerOf(client, "a1")).toMatchObject([{ run, visit }]);
  }, TEST_TIMEOUT_MS);

  it("lists a settled floor run once with status settled and its ending finished", async () => {
    const { client } = await embeddedPage();
    const { run } = await settledRun(client);

    expect(await listedRuns(client)).toMatchObject([{ run, line: "service-line", status: "settled", ending: { outcome: "finished" } }]);
  }, TEST_TIMEOUT_MS);

  it("lists a waiting floor run again after the studio restarts", async () => {
    const first = await embeddedPage();
    const { run, folder } = await waitingRun(first.client);
    const { client } = await restartedPage(first);

    expect(await listedRuns(client)).toEqual([{ run, line: "service-line", folder, status: "waiting", startedAt: expect.stringMatching(ISO_TIME) }]);
  }, TEST_TIMEOUT_MS);

  it("lists floor runs of tickets T-1 and T-2 newest first, each waiting", async () => {
    const { client } = await embeddedPage();
    const older = await waitingRunOf(client, "T-1");
    const newer = await waitingRunOf(client, "T-2");

    expect(await listedRuns(client)).toEqual([
      { run: newer.run, line: "service-line", folder: newer.folder, status: "waiting", startedAt: expect.stringMatching(ISO_TIME) },
      { run: older.run, line: "service-line", folder: older.folder, status: "waiting", startedAt: expect.stringMatching(ISO_TIME) },
    ]);
  }, TEST_TIMEOUT_MS);
});
