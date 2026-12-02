import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { SERVICE_LINE_COLLECTION } from "../backend/test-run.fixtures.js";
import { collectionOnDisk, openClient, type Client } from "../backend/studio.fixtures.js";
import type { ServerFrame } from "../protocol.js";
import { closeServer, listenOnLoopback } from "./loopback-server.js";
import { studioCommand, USAGE, type RunningStudio, type Shell } from "./studio-command.js";

const WAIT_MS = 5000;
const running: RunningStudio[] = [];
const holders: Server[] = [];

async function startedStudio(argv: string[], shell: Shell) {
  const outcome = await studioCommand(argv, shell);

  if (!("running" in outcome)) throw new Error("the studio did not start");
  running.push(outcome.running);
  const { hash, origin } = new URL(outcome.running.pageUrl);

  return { running: outcome.running, origin, fragment: new URLSearchParams(hash.slice(1)) };
}

function collected() {
  const out: string[] = [];
  const err: string[] = [];

  return { out, err, shell: { out: (line: string) => out.push(line), err: (line: string) => err.push(line), pageDir: join(tmpdir(), "no-built-page-here"), openBrowser: () => undefined, pageWaitMs: 3000 } };
}

function recordingBrowser() {
  const opened: string[] = [];

  return { opened, shell: { ...collected().shell, openBrowser: (url: string) => void opened.push(url), pageWaitMs: 300 } };
}

async function heldPort() {
  const holder = createServer();

  holders.push(holder);

  return listenOnLoopback(holder, 0);
}

async function freePort() {
  const probe = createServer();
  const port = await listenOnLoopback(probe, 0);

  await closeServer(probe);

  return port;
}

async function rebindResult(port: number) {
  const rebinder = createServer();

  holders.push(rebinder);

  return listenOnLoopback(rebinder, port).then(() => true, (cause: NodeJS.ErrnoException) => cause.code);
}

async function failedOnTakenPort(portFlag: string) {
  const port = await heldPort();
  const { err, shell } = collected();

  return { port, err, outcome: await studioCommand([collectionOnDisk(WORKER_COLLECTION), "--no-open", portFlag, String(port)], shell) };
}

async function waitingServiceVisitId(client: Pick<Client, "send" | "nextOfType">): Promise<string | undefined> {
  client.send({ id: "t1", type: "test.start", line: "service-line", workspace: mkdtempSync(join(tmpdir(), "floor-studio-workspace-")), entered: {}, permission: "acceptEdits" });
  let changed = await client.nextOfType("test.changed");

  while (changed.state.status !== "waiting") changed = await client.nextOfType("test.changed");

  const [visit] = changed.state.visits;

  return visit.floorVisitId;
}

function printedExport(out: readonly string[], name: string): string | undefined {
  const printed = new RegExp(`${name}=(\\S+)`).exec(out.join("\n"));

  return printed?.[1];
}

async function waitingServiceVisit() {
  const { out, shell } = collected();
  const { fragment, origin } = await startedStudio([collectionOnDisk(SERVICE_LINE_COLLECTION), "--no-open"], shell);
  const client = recordingClient(await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin }));
  const visitId = await waitingServiceVisitId(client);
  const claimStationBuilder = (headers: Record<string, string>) =>
    fetch(`${printedExport(out, "FLOOR_API_URL")}/events/claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${printedExport(out, "FLOOR_SERVICE_TOKEN")}`, "content-type": "application/json", ...headers },
      body: JSON.stringify({ tags: ["station:builder"], limit: 10 }),
      signal: AbortSignal.timeout(WAIT_MS),
    });

  return { client, claimStationBuilder, visitId, floorToken: printedExport(out, "FLOOR_SERVICE_TOKEN") ?? "missing" };
}

function recordingClient(client: Client) {
  const frames: ServerFrame[] = [];

  const next = async () => {
    const frame = await client.next();

    frames.push(frame);

    return frame;
  };

  const nextOfType = async <Type extends ServerFrame["type"]>(type: Type): Promise<Extract<ServerFrame, { type: Type }>> => {
    const frame = await next();

    return frame.type === type ? (frame as Extract<ServerFrame, { type: Type }>) : nextOfType(type);
  };

  return { frames, send: client.send, next, nextOfType };
}

async function claimedState(client: Pick<Client, "nextOfType">) {
  let { state } = await client.nextOfType("test.changed");

  while (!state.visits.some((visit) => visit.dispatch?.claimedBy)) ({ state } = await client.nextOfType("test.changed"));

  return state;
}

function frameTypesCarrying(frames: readonly ServerFrame[], text: string): string[] {
  return frames.filter((frame) => JSON.stringify(frame).includes(text)).map((frame) => frame.type);
}

afterEach(async () => {
  await Promise.all([...running.splice(0).map((studio) => studio.close()), ...holders.splice(0).map(closeServer)]);
});

describe("studioCommand", () => {
  it("prints the usage and exits 0 for --help", async () => {
    const { out, shell } = collected();

    expect([await studioCommand(["--help"], shell), out]).toEqual([{ exitCode: 0 }, [USAGE]]);
  });

  it("lists --floor-port in the help text", async () => {
    const { out, shell } = collected();

    await studioCommand(["--help"], shell);

    expect(out.join("\n").split("\n").filter((line) => line.startsWith("  --floor-port"))).toEqual(["  --floor-port <n>  the port of the test floor custom-station workers connect to, on 127.0.0.1. Default: a free one"]);
  });

  it("prints the reason and the usage to stderr and exits 2 for a bad argument", async () => {
    const { err, out, shell } = collected();

    expect([await studioCommand(["--port", "x"], shell), out, err]).toEqual([{ exitCode: 2 }, [], ["floor-studio: --port needs a whole number from 0 to 65535", USAGE]]);
  });

  it("prints the reason and exits 1 for a directory that does not exist", async () => {
    const { err, shell } = collected();

    expect([await studioCommand(["/no/such/collection", "--no-open"], shell), err]).toEqual([{ exitCode: 1 }, ["floor-studio: /no/such/collection is not a directory"]]);
  });

  it("starts the backend and the page, prints one line with the page url, and carries the socket and token in the fragment", async () => {
    const { out, shell } = collected();
    const { running: started, fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open"], shell);

    expect({ lines: out.length, printed: out[0], origin: origin.startsWith("http://127.0.0.1:"), keys: [...fragment.keys()], socket: fragment.get("socket")?.startsWith("ws://127.0.0.1:") }).toEqual({
      lines: 4,
      printed: `floor-studio: ${started.pageUrl}`,
      origin: true,
      keys: ["socket", "token"],
      socket: true,
    });
  });

  it("prints the test floor's url and token as export lines after the page url", async () => {
    const { out, shell } = collected();

    await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--floor-port", "0"], shell);

    expect(out).toEqual([
      expect.stringMatching(/^floor-studio: http:/),
      "floor-studio: test floor for custom stations:",
      expect.stringMatching(/^ {2}export FLOOR_API_URL=http:\/\/127\.0\.0\.1:\d+$/),
      expect.stringMatching(/^ {2}export FLOOR_SERVICE_TOKEN=[0-9a-f]{64}$/),
    ]);
  });

  it("lets the page, and no other origin, open the socket with the token from the fragment", async () => {
    const { fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--host-key", "review_required"], collected().shell);
    const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });

    expect(await client.next()).toMatchObject({ type: "hello" });
  });

  it("lets a page shown at localhost on the page port open the socket", async () => {
    const { fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open"], collected().shell);
    const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin: `http://localhost:${new URL(origin).port}` });

    expect(await client.next()).toMatchObject({ type: "hello" });
  });

  it("opens the page url in the browser once after 300ms when no page connected", async () => {
    const { opened, shell } = recordingBrowser();
    const { running: started } = await startedStudio([collectionOnDisk(WORKER_COLLECTION)], shell);

    await new Promise((done) => setTimeout(done, 600));

    expect(opened).toEqual([started.pageUrl]);
  });

  it("does not open the browser when a page connected within the 300ms wait", async () => {
    const { opened, shell } = recordingBrowser();
    const { fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION)], shell);
    const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });

    await client.next();
    await new Promise((done) => setTimeout(done, 600));

    expect(opened).toEqual([]);
  });

  it("does not open the browser with --no-open when no page connected", async () => {
    const { opened, shell } = recordingBrowser();

    await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open"], shell);
    await new Promise((done) => setTimeout(done, 600));

    expect(opened).toEqual([]);
  });

  it("serves the built page from its folder at the page url", async () => {
    const pageDir = mkdtempSync(join(tmpdir(), "floor-studio-built-"));

    writeFileSync(join(pageDir, "index.html"), "<h1>built</h1>");
    const { running: started } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open"], { ...collected().shell, pageDir });

    expect(await (await fetch(started.pageUrl, { signal: AbortSignal.timeout(WAIT_MS) })).text()).toBe("<h1>built</h1>");
  });

  it("frees its --floor-port when the running studio closes", { timeout: WAIT_MS }, async () => {
    const floorPort = await freePort();
    const { running: started } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--floor-port", String(floorPort)], collected().shell);

    await started.close();

    expect(await rebindResult(floorPort)).toBe(true);
  });

  it("exits 1 naming the port when --floor-port is taken", async () => {
    const { port, err, outcome } = await failedOnTakenPort("--floor-port");

    expect({ outcome, err }).toEqual({ outcome: { exitCode: 1 }, err: [`floor-studio: the test floor cannot listen on 127.0.0.1:${port}: the port is in use`] });
  });

  it("exits 1 with the listen error when --port is taken", { timeout: WAIT_MS }, async () => {
    const { port, err, outcome } = await failedOnTakenPort("--port");

    expect({ outcome, err }).toEqual({ outcome: { exitCode: 1 }, err: [`floor-studio: listen EADDRINUSE: address already in use 127.0.0.1:${port}`] });
  });

  it("frees its --port again when --floor-port is taken", { timeout: WAIT_MS }, async () => {
    const backendPort = await freePort();
    const outcome = await studioCommand([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--port", String(backendPort), "--floor-port", String(await heldPort())], collected().shell);

    expect({ outcome, rebound: await rebindResult(backendPort) }).toEqual({ outcome: { exitCode: 1 }, rebound: true });
  });

  it("exits 1 with EISDIR and frees its --port when .floor-studio/test-floor.json is a folder", { timeout: WAIT_MS }, async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const port = await freePort();
    const { err, shell } = collected();

    mkdirSync(join(dir, ".floor-studio", "test-floor.json"), { recursive: true });
    const outcome = await studioCommand([dir, "--no-open", "--port", String(port)], shell);

    expect({ outcome, failedOnFolder: err.map((line) => line.startsWith("floor-studio: EISDIR")), rebound: await rebindResult(port) }).toEqual({ outcome: { exitCode: 1 }, failedOnFolder: [true], rebound: true });
  });

  it("exits 1 with EEXIST and frees its page and its --port when .floor-studio/blobs is a file", { timeout: WAIT_MS }, async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const listeningServers = () => process.getActiveResourcesInfo().filter((resource) => resource === "TCPServerWrap").length;
    const port = await freePort();
    const { err, shell } = collected();
    await new Promise((settled) => setTimeout(settled, 50));
    const serversBefore = listeningServers();

    mkdirSync(join(dir, ".floor-studio"), { recursive: true });
    writeFileSync(join(dir, ".floor-studio", "blobs"), "");
    const outcome = await studioCommand([dir, "--no-open", "--port", String(port)], shell);

    const serversClosed = await vi.waitFor(() => listeningServers() <= serversBefore || Promise.reject(new Error("servers still listening"))).catch(() => false);

    expect({ outcome, failedOnFile: err.map((line) => line.startsWith("floor-studio: EEXIST")), serversClosed, rebound: await rebindResult(port) }).toEqual({ outcome: { exitCode: 1 }, failedOnFile: [true], serversClosed: true, rebound: true });
  });

  it("answers 200 with the brief of the waiting service visit of service-line over the test floor it printed", async () => {
    const { out, shell } = collected();
    const { fragment, origin } = await startedStudio([collectionOnDisk(SERVICE_LINE_COLLECTION), "--no-open"], shell);
    const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });
    const floorUrl = printedExport(out, "FLOOR_API_URL");
    const floorToken = printedExport(out, "FLOOR_SERVICE_TOKEN");
    const visitId = await waitingServiceVisitId(client);
    const brief = await fetch(`${floorUrl}/station-runs/${visitId}/brief`, { headers: { authorization: `Bearer ${floorToken}` }, signal: AbortSignal.timeout(WAIT_MS) });

    expect({ status: brief.status, visitId: ((await brief.json()) as { visitId: string }).visitId }).toEqual({ status: 200, visitId });
  });

  it("hands a worker claiming station:builder the one station_run.dispatch of the waiting service visit", async () => {
    const { claimStationBuilder, visitId } = await waitingServiceVisit();
    const claim = await claimStationBuilder({});

    expect(await claim.json()).toEqual([{ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: "station_run.dispatch", tags: ["station:builder"], attempts: 0, payload: { visitId } }]);
  });

  it("pushes test.changed with the service visit claimed by worker-7 on station:builder after worker-7 claims it", async () => {
    const { client, claimStationBuilder } = await waitingServiceVisit();

    await claimStationBuilder({ "x-worker-id": "worker-7" });
    const state = await claimedState(client);

    expect(state.visits[0]).toMatchObject({ dispatch: { tag: "station:builder", claimedBy: "worker-7" } });
  });

  it("sends no frame carrying the FLOOR_SERVICE_TOKEN it printed through the claim of the service visit by worker-7", async () => {
    const { client, claimStationBuilder, floorToken } = await waitingServiceVisit();

    await claimStationBuilder({ "x-worker-id": "worker-7" });
    await claimedState(client);

    expect(frameTypesCarrying(client.frames, floorToken)).toEqual([]);
  });

  it("answers the page's floor.connection with the url and token it printed", async () => {
    const { out, shell } = collected();
    const { fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open"], shell);
    const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });

    await client.next();
    client.send({ id: "c1", type: "floor.connection" });

    expect(await client.next()).toEqual({ id: "c1", type: "result", result: { url: printedExport(out, "FLOOR_API_URL"), token: printedExport(out, "FLOOR_SERVICE_TOKEN") } });
  });
});
