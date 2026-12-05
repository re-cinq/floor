import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { collectionOnDisk } from "../backend/studio.fixtures.js";
import { freeLoopbackPort } from "./loopback-server.js";
import { canListenOn, claimOn, connectFailureOf, EMBEDDED_ARGUMENTS, floorEnvPathIn, liveClusterIds, printedFloor, startedEmbedded, stateFileIn } from "./studio-command-embedded-floor.fixtures.js";
import { closeStarted, collected, floorConnectionAnswer, heldPort, serversClosedTo, settledServerCount } from "./studio-command.fixtures.js";
import { studioCommand, USAGE } from "./studio-command.js";

const holders: Server[] = [];
const CLUSTER_WAIT_MS = 8000;
const TEST_TIMEOUT_MS = 15000;

afterEach(() => closeStarted(holders));

describe("studioCommand with --embedded-floor", () => {
  it("lists --embedded-floor in the usage", () => {
    expect(USAGE).toContain("  --embedded-floor  run test runs on the real floor, embedded (being moved onto; not every request works on it yet)");
  });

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

    expect(await floorConnectionAnswer(started)).toEqual({ id: "c1", type: "result", result: printedFloor(started.dir) });
  });

  it("frees the floor port and refuses a claim to it after the running studio closes", async () => {
    const floorPort = await freeLoopbackPort();
    const { dir, running } = await startedEmbedded(collectionOnDisk(WORKER_COLLECTION), ["--floor-port", String(floorPort)]);
    const floor = printedFloor(dir);

    await running.close();

    expect({ claim: await connectFailureOf(floor), portFree: await canListenOn(floorPort) }).toEqual({ claim: "ECONNREFUSED", portFree: true });
  });
});
