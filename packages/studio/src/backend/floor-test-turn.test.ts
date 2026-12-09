import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SERVICE_TOKEN, startAgentRun, startFloorIn } from "./embedded-floor.fixtures.js";
import { postLog, postTurn, postTurnOn, stayQuiet, turnLinesOf, turnSeqsOf } from "./floor-run-watch.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio, type Client } from "./studio.fixtures.js";
import { REVIEW_LOOP_COLLECTION } from "./test-run.fixtures.js";
import { emptyWorkspace } from "../shell/studio-command-floor-test-start.fixtures.js";

const cleanups: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  await closeStartedStudios();
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function followedRun() {
  const stateFolder = mkdtempSync(join(tmpdir(), "floor-test-turn-"));
  const floor = await startFloorIn(stateFolder);

  cleanups.push(() => floor.stop(), async () => rmSync(stateFolder, { recursive: true, force: true }));
  const studio = await startedStudio({ dir: collectionOnDisk(REVIEW_LOOP_COLLECTION), origins: [] });

  await studio.serveFloor({ url: floor.url, token: SERVICE_TOKEN, onWarning: () => undefined });
  const client = await openClient(studio.url, { token: studio.token });

  client.send({ id: "t1", type: "test.start", line: "review-loop", workspace: emptyWorkspace(), entered: { topic: "tea" }, permission: "acceptEdits" });
  const { result } = await client.nextOfType("result");
  const { run } = result as { run: string };

  await client.nextOfType("test.changed");

  return { floor, client, run };
}

const assistantSays = (text: string) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });

async function framesAfterAnswering(client: Client, run: string) {
  client.send({ id: "r2", type: "test.read", run });
  const frames = [await client.next()];

  while (frames.at(-1)?.type !== "result") frames.push(await client.next());

  return frames;
}

async function turnPostedToFollowedRun({ floor, client, run }: { floor: Awaited<ReturnType<typeof followedRun>>["floor"]; client: Client; run: string }, text: string) {
  const visit = await postTurn({ floor, runId: run }, assistantSays(text));
  const pushed = await client.nextOfType("test.turn");

  return { pushed, expected: { run, visit, line: (await turnLinesOf({ floor }, visit))[0] } };
}

describe("a followed run's agent visit streaming a turn", () => {
  it("pushes test.turn with the run, the visit, the record's seq and its line to a connected page", async () => {
    const { floor, client, run } = await followedRun();

    const visit = await postTurn({ floor, runId: run }, assistantSays("Reading the brief"));

    const pushed = await client.nextOfType("test.turn");

    expect(pushed).toEqual({ type: "test.turn", run, visit, seq: (await turnSeqsOf({ floor }, visit))[0], line: (await turnLinesOf({ floor }, visit))[0] });
  }, 15000);

  it("pushes no test.turn for a turn posted to a run started directly on the floor", async () => {
    const { floor, client, run } = await followedRun();
    const unfollowed = await startAgentRun(floor);

    await postTurn({ floor, runId: unfollowed }, assistantSays("Not yours"));
    await stayQuiet();

    const { pushed, expected } = await turnPostedToFollowedRun({ floor, client, run }, "Yours");

    expect(pushed).toMatchObject(expected);
  }, 15000);

  it("pushes no test.turn for a log record posted to the followed visit", async () => {
    const { floor, client, run } = await followedRun();

    await postLog({ floor, runId: run }, { line: "building" });
    await stayQuiet();

    const { pushed, expected } = await turnPostedToFollowedRun({ floor, client, run }, "Reading the brief");

    expect(pushed).toMatchObject(expected);
  }, 15000);

  it("pushes two test.turn frames with the records' increasing seqs and lines when two turns are posted", async () => {
    const { floor, client, run } = await followedRun();

    const visit = await postTurn({ floor, runId: run }, assistantSays("first"));
    await postTurn({ floor, runId: run }, assistantSays("second"));

    const pushed = [await client.nextOfType("test.turn"), await client.nextOfType("test.turn")];

    const lines = await turnLinesOf({ floor }, visit);
    const seqs = await turnSeqsOf({ floor }, visit);
    const increasing = seqs.map((seq, index) => ({ seq, line: lines[index] })).sort((first, second) => first.seq - second.seq);

    expect(pushed.map(({ seq, line }) => ({ seq, line }))).toEqual(increasing);
  }, 15000);

  it("pushes no test.turn for a turn posted to the visit after the run settled", async () => {
    const { floor, client, run } = await followedRun();
    const visit = await postTurn({ floor, runId: run }, assistantSays("before"));

    await client.nextOfType("test.turn");
    client.send({ id: "c1", type: "test.cancel", run });
    let settled = await client.nextOfType("test.changed");

    while (settled.state.status !== "settled") settled = await client.nextOfType("test.changed");
    await postTurnOn(floor, visit, assistantSays("after"));
    await stayQuiet();
    const frames = await framesAfterAnswering(client, run);

    expect(frames.filter(({ type }) => type === "test.turn")).toEqual([]);
  }, 15000);
});
