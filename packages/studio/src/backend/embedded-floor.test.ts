import { once } from "node:events";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type EmbeddedFloor, startEmbeddedFloor } from "./embedded-floor.js";

const HOST = "127.0.0.1";
const SERVICE_TOKEN = "embedded-service-token";
const VISIT_TOKEN_SECRET = "embedded-visit-token-secret";
const REQUEST_TIMEOUT_MS = 5000;

const holders: Server[] = [];
const floors: EmbeddedFloor[] = [];
const folders: string[] = [];

async function holdPort(): Promise<{ port: number; release: () => Promise<void> }> {
  const holder = createServer().listen(0, HOST);
  holders.push(holder);
  await once(holder, "listening");

  return { port: (holder.address() as AddressInfo).port, release: async () => void (await closeServer(holder)) };
}

async function closeServer(server: Server): Promise<void> {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}

async function vacantPort(): Promise<number> {
  const { port, release } = await holdPort();
  await release();

  return port;
}

async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), "embedded-floor-"));
  folders.push(folder);

  return folder;
}

async function startOn(stateFolder: string, port: number, onWarning?: (message: string) => void): Promise<EmbeddedFloor> {
  const floor = await startEmbeddedFloor({ stateFolder, port, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET, onWarning });
  floors.push(floor);

  return floor;
}

function call(floor: EmbeddedFloor, route: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const authorization = token ? { authorization: `Bearer ${token}` } : undefined;

  return fetch(`${floor.url}${route}`, { ...init, headers: { ...authorization, ...init.headers }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

async function lineIdsOf(floor: EmbeddedFloor): Promise<string[]> {
  const page = (await (await call(floor, "/assembly-lines", {}, SERVICE_TOKEN)).json()) as { items: Array<{ id: string }> };

  return page.items.map(({ id }) => id);
}

function postLine(floor: EmbeddedFloor, id: string): Promise<Response> {
  const [entry, exit] = ["review", "done"];
  const line = { id, entry, exit, args: {}, nodes: [entry, exit].map((node) => ({ id: node })), edges: [{ from: entry, to: exit, on: "success" }] };

  return call(floor, "/assembly-lines", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(line) }, SERVICE_TOKEN);
}

async function isListenable(port: number): Promise<boolean> {
  const probe = createServer().listen(port, HOST);
  const [outcome] = await Promise.race([once(probe, "listening"), once(probe, "error")]);
  await closeServer(probe);

  return outcome === undefined;
}

describe("startEmbeddedFloor", () => {
  afterEach(async () => {
    await Promise.all(floors.splice(0).map((floor) => floor.stop().catch(() => undefined)));
    await Promise.all(holders.splice(0).map(closeServer));
    await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
  });

  it("rejects with the floor port is already in use when a server holds the port", async () => {
    const { port } = await holdPort();

    const failure = await startOn(await tempFolder(), port).then(
      () => null,
      (error: Error) => error.message,
    );

    expect(failure).toEqual(`the floor port ${port} is already in use`);
  });

  it.skipIf(process.getuid?.() === 0)("rethrows the listen EACCES error as it is when the port may not be bound", async () => {
    const failure = await startOn(await tempFolder(), 1).then(
      () => null,
      (error: Error) => error.message,
    );

    expect({ hasEacces: failure?.includes("EACCES"), isInUse: failure?.includes("already in use") }).toEqual({ hasEacces: true, isInUse: false });
  });

  it.skipIf(process.getuid?.() === 0)("warns Could not save floor-state.json when the state folder is read-only, and stop still resolves", async () => {
    const stateFolder = await tempFolder();
    const warnings: string[] = [];
    const floor = await startOn(stateFolder, await vacantPort(), (message) => warnings.push(message));
    await chmod(stateFolder, 0o555);

    try {
      await postLine(floor, "code-review");
      await vi.waitFor(() => expect(warnings).not.toEqual([]));
      const stopOutcome = await floor.stop().then(
        () => "resolved",
        () => "rejected",
      );

      expect({ warning: warnings[0]?.startsWith(`Could not save ${path.join(stateFolder, "floor-state.json")}`), stopOutcome }).toEqual({ warning: true, stopOutcome: "resolved" });
    } finally {
      await chmod(stateFolder, 0o755);
    }
  });

  it("answers 401 without a token, 401 with a wrong token and 200 with the service token on GET /assembly-lines", async () => {
    const floor = await startOn(await tempFolder(), await vacantPort());

    const statuses = await Promise.all([undefined, "wrong-token", SERVICE_TOKEN].map(async (token) => (await call(floor, "/assembly-lines", {}, token)).status));

    expect(statuses).toEqual([401, 401, 200]);
  });

  it("starts empty and warns once naming floor-state.json when the snapshot is not JSON", async () => {
    const stateFolder = await tempFolder();
    await writeFile(path.join(stateFolder, "floor-state.json"), "this is not json");
    const warnings: string[] = [];

    const floor = await startOn(stateFolder, await vacantPort(), (message) => warnings.push(message));

    expect({ lineIds: await lineIdsOf(floor), warnings: warnings.map((message) => message.includes("floor-state.json")) }).toEqual({ lineIds: [], warnings: [true] });
  });

  it("creates the state folder and starts when it does not exist", async () => {
    const stateFolder = path.join(await tempFolder(), "not", "yet", "there");

    const floor = await startOn(stateFolder, await vacantPort());

    expect(await lineIdsOf(floor)).toEqual([]);
  });

  it("lists code-review after stop and a second start on the same folder", async () => {
    const stateFolder = await tempFolder();
    const first = await startOn(stateFolder, await vacantPort());
    await postLine(first, "code-review");
    await first.stop();

    const second = await startOn(stateFolder, await vacantPort());

    expect(await lineIdsOf(second)).toEqual(["code-review"]);
  });

  it("frees the port after stop", async () => {
    const port = await vacantPort();
    const floor = await startOn(await tempFolder(), port);
    await floor.stop();

    expect(await isListenable(port)).toEqual(true);
  });

  it("reports url as http://127.0.0.1:<port>", async () => {
    const port = await vacantPort();

    const floor = await startOn(await tempFolder(), port);

    expect(floor.url).toEqual(`http://127.0.0.1:${port}`);
  });
});
