import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { collectionOnDisk, openClient } from "../backend/studio.fixtures.js";
import { listenOnLoopback } from "./loopback-server.js";
import { vacantPort } from "./vacant-port.fixtures.js";
import { closeStarted, collected, floorConnectionAnswer, heldPort, printedExport, startedStudio, WAIT_MS } from "./studio-command.fixtures.js";
import { studioCommand, USAGE } from "./studio-command.js";

const holders: Server[] = [];

function recordingBrowser() {
  const opened: string[] = [];

  return { opened, shell: { ...collected().shell, openBrowser: (url: string) => void opened.push(url), pageWaitMs: 300 } };
}

async function rebindResult(port: number) {
  const rebinder = createServer();

  holders.push(rebinder);

  return listenOnLoopback(rebinder, port).then(() => true, (cause: NodeJS.ErrnoException) => cause.code);
}

async function failedOnTakenPort(portFlag: string) {
  const port = await heldPort(holders);
  const { err, shell } = collected();

  return { port, err, outcome: await studioCommand([collectionOnDisk(WORKER_COLLECTION), "--no-open", portFlag, String(port)], shell) };
}

afterEach(() => {
  vi.unstubAllEnvs();

  return closeStarted(holders);
});

describe("studioCommand", () => {
  it("prints the usage and exits 0 for --help", async () => {
    const { out, shell } = collected();

    expect([await studioCommand(["--help"], shell), out]).toEqual([{ exitCode: 0 }, [USAGE]]);
  });

  it("lists --floor-port in the help text", async () => {
    const { out, shell } = collected();

    await studioCommand(["--help"], shell);

    expect(out.join("\n").split("\n").filter((line) => line.startsWith("  --floor-port"))).toEqual(["  --floor-port <n>  the port of the floor your own stations' workers connect to, on 127.0.0.1. Default: the port kept in .floor-studio/floor.env, a free one the first time"]);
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
      lines: 2,
      printed: `floor-studio: ${started.pageUrl}`,
      origin: true,
      keys: ["socket", "token"],
      socket: true,
    });
  });

  it("prints the floor.env path after the page url", async () => {
    const { out, shell } = collected();
    const dir = collectionOnDisk(WORKER_COLLECTION);

    await startedStudio([dir, "--no-open", "--floor-port", "0"], shell);

    expect(out).toEqual([expect.stringMatching(/^floor-studio: http:/), `floor-studio: floor for your own stations: ${join(dir, ".floor-studio", "floor.env")}`]);
  });

  it("lets the page, and no other origin, open the socket with the token from the fragment", async () => {
    const { fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--host-key", "review_required"], collected().shell);
    const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });

    expect(await client.next()).toMatchObject({ type: "hello" });
  });

  it("lets the --origin page open the socket and refuses another origin", async () => {
    const { fragment } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--origin", "http://localhost:5173"], collected().shell);
    const options = { token: fragment.get("token") ?? "" };
    const socket = fragment.get("socket") ?? "";
    const opened = await openClient(socket, { ...options, origin: "http://localhost:5173" }).then(async (client) => (await client.next()).type, (cause: Error) => cause.message);
    const refused = await openClient(socket, { ...options, origin: "http://localhost:9999" }).then(() => "opened", (cause: Error) => cause.message);

    expect({ opened, refused: refused.startsWith("refused") }).toEqual({ opened: "hello", refused: true });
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

  it("frees its --floor-port when the running studio closes", async () => {
    const floorPort = await vacantPort();
    const { running: started } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--floor-port", String(floorPort)], collected().shell);

    await started.close();

    expect(await rebindResult(floorPort)).toBe(true);
  });

  it("exits 1 naming the port when --floor-port is taken", async () => {
    const { port, err, outcome } = await failedOnTakenPort("--floor-port");

    expect({ outcome, err }).toEqual({ outcome: { exitCode: 1 }, err: [`floor-studio: the floor port ${port} is already in use`] });
  });

  it("exits 1 with the listen error when --port is taken", async () => {
    const { port, err, outcome } = await failedOnTakenPort("--port");

    expect({ outcome, err }).toEqual({ outcome: { exitCode: 1 }, err: [`floor-studio: listen EADDRINUSE: address already in use 127.0.0.1:${port}`] });
  });

  it("frees its --port again when --floor-port is taken", async () => {
    const backendPort = await vacantPort();
    const outcome = await studioCommand([collectionOnDisk(WORKER_COLLECTION), "--no-open", "--port", String(backendPort), "--floor-port", String(await heldPort(holders))], collected().shell);

    expect({ outcome, rebound: await rebindResult(backendPort) }).toEqual({ outcome: { exitCode: 1 }, rebound: true });
  });

  it("exits 1 with EISDIR and frees its --port when .floor-studio/floor.env is a folder", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const port = await vacantPort();
    const { err, shell } = collected();

    mkdirSync(join(dir, ".floor-studio", "floor.env"), { recursive: true });
    const outcome = await studioCommand([dir, "--no-open", "--port", String(port)], shell);

    expect({ outcome, failedOnFolder: err.map((line) => line.startsWith("floor-studio: EISDIR")), rebound: await rebindResult(port) }).toEqual({ outcome: { exitCode: 1 }, failedOnFolder: [true], rebound: true });
  });

  it("exits 1 naming the minimum when FLOOR_STUDIO_TOKEN is shorter than 32 characters", async () => {
    const { err, shell } = collected();

    vi.stubEnv("FLOOR_STUDIO_TOKEN", "x".repeat(31));

    expect({ outcome: await studioCommand([collectionOnDisk(WORKER_COLLECTION), "--no-open"], shell), err }).toEqual({ outcome: { exitCode: 1 }, err: ["floor-studio: FLOOR_STUDIO_TOKEN must be at least 32 characters"] });
  });

  it("uses a 32-character FLOOR_STUDIO_TOKEN as the page url token and the socket token", async () => {
    const token = "t".repeat(32);
    const { shell } = collected();

    vi.stubEnv("FLOOR_STUDIO_TOKEN", token);
    const { fragment, origin } = await startedStudio([collectionOnDisk(WORKER_COLLECTION), "--no-open"], shell);
    const client = await openClient(fragment.get("socket") ?? "", { token, origin });

    expect({ urlToken: fragment.get("token"), firstFrame: (await client.next()).type }).toEqual({ urlToken: token, firstFrame: "hello" });
  });

  it("answers the page's floor.connection with the url and token it printed", async () => {
    const dir = collectionOnDisk(WORKER_COLLECTION);
    const started = await startedStudio([dir, "--no-open"], collected().shell);

    expect(await floorConnectionAnswer(started)).toEqual({ id: "c1", type: "result", result: { url: printedExport(dir, "FLOOR_API_URL"), token: printedExport(dir, "FLOOR_SERVICE_TOKEN"), envPath: join(dir, ".floor-studio", "floor.env") } });
  });
});
