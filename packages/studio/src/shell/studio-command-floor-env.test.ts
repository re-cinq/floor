import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { collectionOnDisk } from "../backend/studio.fixtures.js";
import { freeLoopbackPort, listenOnLoopback } from "./loopback-server.js";
import { closeStarted, collected, serversClosedTo, settledServerCount, startedStudio, WAIT_MS } from "./studio-command.fixtures.js";
import { studioCommand } from "./studio-command.js";

const TOKEN = "ab".repeat(32);
const holders: Server[] = [];

const envPathIn = (dir: string): string => join(dir, ".floor-studio", "floor.env");
const floorEnvIn = (dir: string) => parseEnv(readFileSync(envPathIn(dir), "utf8"));

afterEach(() => closeStarted(holders));

describe("studioCommand with floor.env", () => {
  it("exits 1 naming a malformed floor.env and leaves nothing listening", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const { err, shell } = collected();
    const serversBefore = await settledServerCount();

    mkdirSync(join(dir, ".floor-studio"), { recursive: true });
    writeFileSync(envPathIn(dir), "FLOOR_API_URL=http://localhost:1\n");
    const outcome = await studioCommand([dir, "--no-open"], shell);

    const serversClosed = await serversClosedTo(serversBefore);

    expect({ outcome, failure: err.map((line) => line.startsWith("floor-studio: ") && line.includes(envPathIn(dir))), serversClosed }).toEqual({ outcome: { exitCode: 1 }, failure: [true], serversClosed: true });
  });

  it("exits 1 naming the stored port and the --floor-port hint when another server holds it", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const holder = createServer();
    const { err, shell } = collected();

    holders.push(holder);
    const port = await listenOnLoopback(holder, 0);
    mkdirSync(join(dir, ".floor-studio"), { recursive: true });
    writeFileSync(envPathIn(dir), `FLOOR_API_URL=http://127.0.0.1:${port}\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`);
    const outcome = await studioCommand([dir, "--no-open"], shell);

    expect({ outcome, failure: err.map((line) => line.startsWith("floor-studio: ") && line.includes(String(port)) && line.includes("--floor-port")) }).toEqual({ outcome: { exitCode: 1 }, failure: [true] });
  });

  it("serves the floor on the same port with the same token when started twice on one collection", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const first = await startedStudio([dir, "--no-open"], collected().shell);
    const firstEnv = floorEnvIn(dir);

    await first.running.close();
    await startedStudio([dir, "--no-open"], collected().shell);

    expect({ secondEnv: floorEnvIn(dir), firstEnv }).toEqual({ secondEnv: firstEnv, firstEnv: { FLOOR_API_URL: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/), FLOOR_SERVICE_TOKEN: expect.stringMatching(/^[0-9a-f]{64}$/) } });
  });

  it("uses --floor-port and writes it to floor.env", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const port = await freeLoopbackPort();

    await startedStudio([dir, "--no-open", "--floor-port", String(port)], collected().shell);

    expect(floorEnvIn(dir)).toEqual({ FLOOR_API_URL: `http://127.0.0.1:${port}`, FLOOR_SERVICE_TOKEN: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it("answers 204 to a claim made with the URL and token read from floor.env", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);

    await startedStudio([dir, "--no-open"], collected().shell);
    const floorEnv = floorEnvIn(dir);
    const claim = await fetch(`${floorEnv.FLOOR_API_URL}/events/claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${floorEnv.FLOOR_SERVICE_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ tags: ["station:builder"], limit: 10 }),
      signal: AbortSignal.timeout(WAIT_MS),
    });

    expect(claim.status).toEqual(204);
  });
});
