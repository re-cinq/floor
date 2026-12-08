import { chmodSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { STORE_FOLDER } from "../backend/store-folder.js";
import type { ServerFrame } from "../protocol.js";
import { closeStarted, type recordingClient } from "./studio-command.fixtures.js";
import { stateFileIn } from "./studio-command-embedded-floor.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, KEYED_ENUM_DIGEST_COLLECTION, restartedPage, settledRun, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 20000;
const LIFTED_MODE = 0o700;
const READ_ONLY_MODE = 0o500;

type Client = ReturnType<typeof recordingClient>;

const PUBLISHING_SERVICE_COLLECTION: readonly CollectionFile[] = KEYED_ENUM_DIGEST_COLLECTION.map((file) => ({ ...file, text: file.text.replace("    kind: human\n", "    kind: service\n") }));

let lockedFolder: string | undefined;

afterEach(async () => {
  if (lockedFolder) chmodSync(lockedFolder, LIFTED_MODE);
  lockedFolder = undefined;
  await closeStarted([]);
  vi.unstubAllEnvs();
});

async function readOf(client: Client, run: string): Promise<unknown> {
  client.send({ id: `read-${run}`, type: "test.read", run });

  return answerOf(client, `read-${run}`);
}

async function settledPublishingRun(client: Client): Promise<{ run: string; publishVisit: string }> {
  const { run, visit: buildVisit } = await waitingRun(client);

  client.send({ id: "r1", type: "test.report", run, visit: buildVisit, outcome: "success", produced: { digest: "abc" } });
  await answerOf(client, "r1");
  const publishVisit = await visitIdAt(client, run, 1);

  client.send({ id: "r2", type: "test.report", run, visit: publishVisit, outcome: "approved", produced: {} });
  await answerOf(client, "r2");
  await stateWithStatusOf(client, "settled", run);

  return { run, publishVisit };
}

async function visitIdAt(client: Client, run: string, index: number): Promise<string> {
  const { visits } = (await readOf(client, run)) as { visits: { id: string }[] };

  return visits[index]?.id ?? visitIdAt(client, run, index);
}

async function runsStartedBy(client: Client, ids: string[]): Promise<string[]> {
  const answerTo = (id: string): ServerFrame | undefined => client.frames.find((frame) => (frame.type === "result" || frame.type === "refused") && frame.id === id);

  while (!ids.every(answerTo)) await client.next();

  return ids.map((id) => {
    const frame = answerTo(id);

    return frame?.type === "result" ? (frame.result as { run: string }).run : `refused: ${frame?.type === "refused" ? frame.reason : "no answer"}`;
  });
}

describe("test.read after the studio restarts on the same collection and floor state", () => {
  it("answers a waiting state with the run's waiting visit when the run still waits on its service visit", async () => {
    const first = await embeddedPage();
    const { run, visit } = await waitingRun(first.client);
    const { client } = await restartedPage(first);

    expect(await readOf(client, run)).toMatchObject({ status: "waiting", visits: [{ id: visit, report: null }] });
  }, TEST_TIMEOUT_MS);

  it("warns the run is not followed again and refuses test.read of it when its studio-run.json holds broken JSON", async () => {
    const first = await embeddedPage();
    const { run, folder } = await waitingRun(first.client);
    const { client, err } = await restartedPage(first, () => writeFileSync(join(folder, "studio-run.json"), "{broken"));

    expect({ warned: err.some((line) => line.includes(`run ${run} is not followed again`)), read: await readOf(client, run) }).toEqual({ warned: true, read: `refused: there is no test run ${run}` });
  }, TEST_TIMEOUT_MS);

  it("warns the floor has no run and starts when floor-state.json is gone before the restart", async () => {
    const first = await embeddedPage();
    const { run } = await waitingRun(first.client);
    const { client, err } = await restartedPage(first, () => rmSync(stateFileIn(first.dir)));

    expect({ err, read: await readOf(client, run) }).toEqual({ err: [`floor-studio: run ${run} is not followed again: the floor has no run ${run}`], read: `refused: there is no test run ${run}` });
  }, TEST_TIMEOUT_MS);

  it("answers a new run, not a refusal for missing picks, when a settled run from before the restart is replayed", async () => {
    const first = await embeddedPage();
    const { run, visit } = await settledRun(first.client);
    const { client } = await restartedPage(first);

    client.send({ id: "p1", type: "test.replay", run, visit, permission: "acceptEdits" });

    expect(await answerOf(client, "p1")).toMatchObject({ run: expect.any(String) });
  }, TEST_TIMEOUT_MS);

  it("shows replayOf the source run and its build visit copiedFrom it when a replay from before the restart is read", async () => {
    const first = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const source = await settledPublishingRun(first.client);

    first.client.send({ id: "p1", type: "test.replay", run: source.run, visit: source.publishVisit, permission: "acceptEdits" });
    const replay = (await answerOf(first.client, "p1")) as { run: string };

    await stateWithStatusOf(first.client, "waiting", replay.run);
    const { client } = await restartedPage(first);

    expect(await readOf(client, replay.run)).toMatchObject({ replayOf: { run: source.run, visit: source.publishVisit }, visits: [{ nodeId: "build", copiedFrom: source.run }, { nodeId: "publish" }] });
  }, TEST_TIMEOUT_MS);

  it("follows both runs again when two test.start requests for tickets T-1 and T-2 are sent at once", async () => {
    const first = await embeddedPage();
    const tickets = ["T-1", "T-2"];

    tickets.forEach((ticket) => first.client.send({ id: ticket, type: "test.start", line: "service-line", workspace: emptyWorkspace(), entered: { ticket }, permission: "acceptEdits" }));
    const runs = await runsStartedBy(first.client, tickets);

    const { client } = await restartedPage(first);
    const reads: unknown[] = [];

    for (const run of runs) reads.push(await readOf(client, run));

    expect({ runs: runs.map((answer) => !answer.startsWith("refused")), reads: reads.map((read) => (read as { status?: string }).status) }).toEqual({ runs: [true, true], reads: ["waiting", "waiting"] });
  }, TEST_TIMEOUT_MS);

  it("answers the started run and warns it will not be followed after a restart when the studio folder cannot be written", async () => {
    const { client, dir, err } = await embeddedPage();

    lockedFolder = join(dir, STORE_FOLDER);
    chmodSync(lockedFolder, READ_ONLY_MODE);
    client.send({ id: "t1", type: "test.start", line: "service-line", workspace: emptyWorkspace(), entered: { ticket: "T-1" }, permission: "acceptEdits" });
    const { run } = (await answerOf(client, "t1")) as { run: string };

    expect(err).toContainEqual(expect.stringMatching(new RegExp(`^floor-studio: run ${run} will not be followed after a restart: .+`)));
  }, TEST_TIMEOUT_MS);

  it("follows run B again and not run A after a restart when only run A started while the studio folder could not be written", async () => {
    const first = await embeddedPage();

    lockedFolder = join(first.dir, STORE_FOLDER);
    chmodSync(lockedFolder, READ_ONLY_MODE);
    first.client.send({ id: "a", type: "test.start", line: "service-line", workspace: emptyWorkspace(), entered: { ticket: "T-A" }, permission: "acceptEdits" });
    const { run: runA } = (await answerOf(first.client, "a")) as { run: string };

    chmodSync(lockedFolder, LIFTED_MODE);
    first.client.send({ id: "b", type: "test.start", line: "service-line", workspace: emptyWorkspace(), entered: { ticket: "T-B" }, permission: "acceptEdits" });
    const { run: runB } = (await answerOf(first.client, "b")) as { run: string };
    const { client } = await restartedPage(first);

    expect({ warnedA: first.err.some((line) => line.includes(`run ${runA} will not be followed after a restart`)), readA: await readOf(client, runA), readB: await readOf(client, runB) }).toEqual({ warnedA: true, readA: `refused: there is no test run ${runA}`, readB: expect.objectContaining({ status: "waiting" }) });
  }, TEST_TIMEOUT_MS);
});
