import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { ServerFrame } from "../protocol.js";
import { SERVICE_TOKEN, postJson, readJson, relayedFloor, reportOpenVisit, startFloorIn, type UpgradeHandling } from "./embedded-floor.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio, type Client } from "./studio.fixtures.js";
import { workerWithMcpUrlSetting } from "./floor-run-start.fixtures.js";
import { changedFrame, emptyWorkspace, KEYED_SERVICE_COLLECTION, TWO_STEP_COLLECTION } from "../shell/studio-command-floor-test-start.fixtures.js";

const cleanups: Array<() => Promise<unknown>> = [];
const PROBLEM_WAIT_MS = 3000;

afterEach(async () => {
  await closeStartedStudios();
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function studioOnRelayedFloor(prefix: string, { lineId = "service-line", files = KEYED_SERVICE_COLLECTION, runEnv, ...relaying }: UpgradeHandling & { lineId?: string; files?: readonly CollectionFile[]; runEnv?: Record<string, string> } = {}) {
  const stateFolder = mkdtempSync(join(tmpdir(), prefix));
  const floor = await startFloorIn(stateFolder);
  const relay = await relayedFloor(floor, relaying);

  cleanups.push(relay.close, () => floor.stop(), async () => rmSync(stateFolder, { recursive: true, force: true }));
  const studio = await startedStudio({ dir: collectionOnDisk(files), origins: [], runEnv });

  await studio.serveFloor({ url: relay.url, token: SERVICE_TOKEN, onWarning: () => undefined });
  const client = await openClient(studio.url, { token: studio.token });

  client.send({ id: "t1", type: "test.start", line: lineId, workspace: emptyWorkspace(), entered: { ticket: "T-1" }, permission: "acceptEdits" });
  const { result } = await startAnswer(client);
  const { run, folder } = result as { run: string; folder: string };

  return { studio, client, relay, floor, run, folder };
}

async function startAnswer(client: Client): Promise<Extract<ServerFrame, { type: "result" }>> {
  const frame = await client.next();

  enforce(frame.type !== "refused", `the start was refused: ${frame.type === "refused" ? frame.reason : ""}`);

  return frame.type === "result" ? frame : startAnswer(client);
}

async function readRun(client: Client, run: string): Promise<unknown> {
  client.send({ id: "t2", type: "test.read", run });

  return (await client.nextOfType("result")).result;
}

async function changedWithProblem(client: Client): Promise<unknown> {
  const heard = async (): Promise<unknown> => {
    const { state } = await client.nextOfType("test.changed");

    return state.problem === undefined ? heard() : state;
  };

  const silence = new Promise<string>((giveUp) => setTimeout(() => giveUp("no test.changed carried a problem"), PROBLEM_WAIT_MS).unref());

  return Promise.race([heard(), silence]);
}

describe("reading a just-started floor run", () => {
  it("answers a running state with no visits when the run is read before the floor's first frame", async () => {
    const { client, run, folder } = await studioOnRelayedFloor("floor-read-before-frame-", { holdWatches: true });

    client.send({ id: "t2", type: "test.read", run });

    expect(await client.next()).toMatchObject({ id: "t2", type: "result", result: { folder, lineId: "service-line", status: "running", visits: [] } });
  }, 15000);
});

describe("a problem while following a run", () => {
  it("keeps the last good state and adds the read problem when the floor's reads fail after the run waits", async () => {
    const { client, relay, floor, run } = await studioOnRelayedFloor("floor-read-problem-");
    const { state: lastGood } = await changedFrame(client, "waiting");

    relay.breakReads();
    await postJson(floor, `/assembly-runs/${run}/cancel`, { reason: "stopped by the test" });
    const changed = await changedWithProblem(client);
    const read = await readRun(client, run);
    const readProblem = { ...lastGood, problem: expect.stringMatching(new RegExp(`^Could not read run ${run}: .+`)) as string };

    expect({ changed, read }).toEqual({ changed: readProblem, read: readProblem });
  }, 15000);

  it("adds the refusal to the starting state when the floor refuses the watch's token", async () => {
    const { client, run } = await studioOnRelayedFloor("floor-refused-watch-", { wrongWatchToken: true });
    const refused = { status: "running", visits: [], problem: `The floor refused to show run ${run}: a run is watched with the service token` };

    const read = await vi.waitFor(async () => {
      const state = await readRun(client, run);

      enforce((state as { problem?: string }).problem !== undefined, "the refusal is not told yet");

      return state;
    });

    expect(read).toMatchObject(refused);
  }, 15000);

  it("drops the read problem from the next good state when the floor's reads work again", async () => {
    const { client, relay, floor, run } = await studioOnRelayedFloor("floor-problem-cleared-", { files: TWO_STEP_COLLECTION });

    await changedFrame(client, "waiting");
    relay.breakReads();
    await reportOpenVisit(floor, run);
    await changedWithProblem(client);
    relay.restoreReads();
    await reportOpenVisit(floor, run);
    const { state: settled } = await changedFrame(client, "settled");
    const read = await readRun(client, run);

    expect({ settled, read, problemKept: "problem" in settled }).toEqual({ settled: expect.objectContaining({ status: "settled" }), read: settled, problemKept: false });
  }, 15000);
});

describe("starting a line whose agent holds a ${NAME} setting", () => {
  it("starts the line with its agent's mcp_servers url filled from LORE_MCP_URL in the studio's runEnv", async () => {
    const { floor } = await studioOnRelayedFloor("floor-start-env-", { lineId: "flow", files: workerWithMcpUrlSetting(), runEnv: { LORE_MCP_URL: "http://127.0.0.1:7/mcp" } });

    expect(await readJson(floor, "/agent-definitions/worker")).toMatchObject({
      body: { settings: { config: { mcp_servers: [{ name: "lore", url: "http://127.0.0.1:7/mcp" }] } } },
    });
  }, 15000);
});

describe("closing the studio", () => {
  it("leaves no live watch open on the floor when a followed run is still waiting", async () => {
    const { studio, client, relay } = await studioOnRelayedFloor("floor-follow-close-");

    await changedFrame(client, "waiting");
    const whileOpen = relay.liveWatches();

    await studio.close();
    await vi.waitFor(() => enforce(relay.liveWatches() === 0, "a watch is still open"), { timeout: 3000 }).catch(() => undefined);

    expect({ watchedWhileOpen: whileOpen > 0, watchedAfterClose: relay.liveWatches() }).toEqual({ watchedWhileOpen: true, watchedAfterClose: 0 });
  }, 15000);
});
