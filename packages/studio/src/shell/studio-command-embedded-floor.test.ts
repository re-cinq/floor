import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { collectionOnDisk } from "../backend/studio.fixtures.js";
import { freeLoopbackPort } from "./loopback-server.js";
import { startAgentRun } from "../backend/embedded-floor.fixtures.js";
import { ANSWER_STATION, ANSWER_TEXT, canListenOn, claimOn, connectFailureOf, EMBEDDED_ARGUMENTS, floorEnvPathIn, installAnswerWritingClaude, liveClusterIds, printedFloor, removeAnswerWritingClaudes, SNAPSHOT_WITH_TAGLESS_CHANGE_EVENT, startedEmbedded, stateFileIn, waitForLingeringClaude } from "./studio-command-embedded-floor.fixtures.js";
import { closeStarted, collected, floorConnectionAnswer, heldPort, serversClosedTo, settledServerCount, startedStudio } from "./studio-command.fixtures.js";
import { studioCommand, USAGE } from "./studio-command.js";

const holders: Server[] = [];
const CLUSTER_WAIT_MS = 8000;
const TEST_TIMEOUT_MS = 15000;

afterEach(async () => {
  await closeStarted(holders);
  removeAnswerWritingClaudes();
});

describe("studioCommand without --embedded-floor", () => {
  it("lists the cluster local in /version within seconds, the embedded floor being the default", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);

    await startedStudio([dir, "--no-open"], collected().shell);

    await vi.waitFor(async () => expect(await liveClusterIds(printedFloor(dir))).toEqual(["local"]), { timeout: CLUSTER_WAIT_MS });
  }, TEST_TIMEOUT_MS);

  it("leaves the usage free of the being-moved-onto note", () => {
    expect(USAGE).not.toContain("being moved onto");
  });
});

describe("studioCommand with --embedded-floor", () => {
  it("exits 1 naming the port, writing no floor.env or floor-state.json and leaving nothing listening when --floor-port is taken", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const port = await heldPort(holders);
    const { err, shell } = collected();
    const serversBefore = await settledServerCount();

    const outcome = await studioCommand([dir, ...EMBEDDED_ARGUMENTS, "--floor-port", String(port)], shell);

    expect({ outcome, err, left: [existsSync(floorEnvPathIn(dir)), existsSync(stateFileIn(dir))], serversClosed: await serversClosedTo(serversBefore) }).toEqual({
      outcome: { exitCode: 1 },
      err: [`floor-studio: the floor port ${port} is already in use`],
      left: [false, false],
      serversClosed: true,
    });
  });

  it("warns once about the snapshot and starts when floor-state.json holds not json", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);

    mkdirSync(dirname(stateFileIn(dir)), { recursive: true });
    writeFileSync(stateFileIn(dir), "not json");
    const { err } = await startedEmbedded(dir);

    expect(err).toEqual([`floor-studio: Ignoring ${stateFileIn(dir)}: it is not a Floor state snapshot, starting empty`]);
  });

  it("warns the floor refused PUT /clusters/local with 500 once the local agents register when floor-state.json holds a change event without tags", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);

    mkdirSync(dirname(stateFileIn(dir)), { recursive: true });
    writeFileSync(stateFileIn(dir), SNAPSHOT_WITH_TAGLESS_CHANGE_EVENT);
    const { err } = await startedEmbedded(dir);

    await vi.waitFor(() => err.length > 0 || Promise.reject(new Error("no warning yet")), { timeout: CLUSTER_WAIT_MS });

    expect([...new Set(err)]).toEqual(["floor-studio: The local agents could not reach the floor: the floor refused PUT /clusters/local with 500: An internal server error occurred"]);
  }, TEST_TIMEOUT_MS);

  it("answers 401 with the missing or invalid bearer token problem to a claim with a wrong service token", async () => {
    const { dir } = await startedEmbedded();
    const claim = await claimOn(printedFloor(dir), "wrong-token");

    expect({ status: claim.status, problem: await claim.json() }).toEqual({
      status: 401,
      problem: { type: "about:blank", title: "Unauthorized", status: 401, detail: "missing or invalid bearer token" },
    });
  });

  it("answers 204 to a claim made with the URL and token read from floor.env when nothing waits", async () => {
    const { dir } = await startedEmbedded();

    expect((await claimOn(printedFloor(dir))).status).toEqual(204);
  });

  it("lists the cluster local in /version within seconds, the real floor with its agents beside it", async () => {
    const { dir } = await startedEmbedded();

    await vi.waitFor(async () => expect(await liveClusterIds(printedFloor(dir))).toEqual(["local"]), { timeout: CLUSTER_WAIT_MS });
  }, TEST_TIMEOUT_MS);

  it("answers the page's floor.connection with the url and token floor.env holds", async () => {
    const started = await startedEmbedded();

    expect(await floorConnectionAnswer(started)).toEqual({ id: "c1", type: "result", result: { ...printedFloor(started.dir), envPath: floorEnvPathIn(started.dir) } });
  });

  it("keeps the answer the lingering claude wrote in floor-state.json when the studio closes mid-visit", async () => {
    installAnswerWritingClaude();
    const { dir, running } = await startedEmbedded();

    const floor = printedFloor(dir);

    await startAgentRun(floor, floor.token, ANSWER_STATION);
    await waitForLingeringClaude(dir);
    await running.close();

    expect({ answerKept: readFileSync(stateFileIn(dir), "utf8").includes(Buffer.from(ANSWER_TEXT).toString("base64")) }).toEqual({ answerKept: true });
  }, TEST_TIMEOUT_MS);

  it("frees the floor port and refuses a claim to it after the running studio closes", async () => {
    const floorPort = await freeLoopbackPort();
    const { dir, running } = await startedEmbedded(collectionOnDisk(WORKER_COLLECTION), ["--floor-port", String(floorPort)]);
    const floor = printedFloor(dir);

    await running.close();

    expect({ claim: await connectFailureOf(floor), portFree: await canListenOn(floorPort) }).toEqual({ claim: "ECONNREFUSED", portFree: true });
  });
});
