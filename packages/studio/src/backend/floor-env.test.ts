import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { floorEnvFor, saveFloorEnv } from "./floor-env.js";

const TOKEN = "ab".repeat(32);
const OLDER_TOKEN = "cd".repeat(32);
const folders: string[] = [];

function collection(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "floor-env-"));

  folders.push(dir);
  mkdirSync(join(dir, ".floor-studio"));
  Object.entries(files).forEach(([name, text]) => writeFileSync(join(dir, ".floor-studio", name), text));

  return dir;
}

function countingFreePort(port: number) {
  let asked = 0;

  return { freePort: async () => (asked++, port), asked: () => asked };
}

const envPath = (dir: string): string => join(dir, ".floor-studio", "floor.env");
const envText = (dir: string): string => readFileSync(envPath(dir), "utf8");
const envLines = (port: number, token = TOKEN): string => `FLOOR_API_URL=http://127.0.0.1:${port}\nFLOOR_SERVICE_TOKEN=${token}\n`;

afterEach(() => {
  folders.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("floorEnvFor", () => {
  it.each([
    { label: "no FLOOR_SERVICE_TOKEN", text: "FLOOR_API_URL=http://127.0.0.1:4100\n", wrong: "FLOOR_SERVICE_TOKEN is missing" },
    { label: "no FLOOR_API_URL", text: `FLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL is missing" },
    { label: "an empty FLOOR_SERVICE_TOKEN", text: `FLOOR_API_URL=http://127.0.0.1:4100\nFLOOR_SERVICE_TOKEN=\n`, wrong: "FLOOR_SERVICE_TOKEN is missing" },
    { label: "a localhost URL", text: `FLOOR_API_URL=http://localhost:4100\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL must be http://127.0.0.1:<port> with a port from 1 to 65535, not http://localhost:4100" },
    { label: "an https URL", text: `FLOOR_API_URL=https://127.0.0.1:4100\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL must be http://127.0.0.1:<port> with a port from 1 to 65535, not https://127.0.0.1:4100" },
    { label: "a URL without a port", text: `FLOOR_API_URL=http://127.0.0.1\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL must be http://127.0.0.1:<port> with a port from 1 to 65535, not http://127.0.0.1" },
    { label: "port 0", text: `FLOOR_API_URL=http://127.0.0.1:0\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL must be http://127.0.0.1:<port> with a port from 1 to 65535, not http://127.0.0.1:0" },
    { label: "port 65536", text: `FLOOR_API_URL=http://127.0.0.1:65536\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL must be http://127.0.0.1:<port> with a port from 1 to 65535, not http://127.0.0.1:65536" },
    { label: "a URL with a path", text: `FLOOR_API_URL=http://127.0.0.1:4100/api\nFLOOR_SERVICE_TOKEN=${TOKEN}\n`, wrong: "FLOOR_API_URL must be http://127.0.0.1:<port> with a port from 1 to 65535, not http://127.0.0.1:4100/api" },
    { label: "an empty file", text: "", wrong: "FLOOR_API_URL is missing" },
  ])("refuses a floor.env with $label and leaves it byte for byte", async ({ text, wrong }) => {
    const dir = collection({ "floor.env": text });
    const { freePort, asked } = countingFreePort(4200);

    const failure = await floorEnvFor(dir, { freePort }).catch((cause: Error) => cause.message);

    expect({ failure, left: envText(dir), freePortCalls: asked() }).toEqual({
      failure: `${envPath(dir)} is not a floor.env the studio wrote: ${wrong}; delete it to get a new one`,
      left: text,
      freePortCalls: 0,
    });
  });

  it("answers the free port and a 64 hex token and writes no floor.env on a collection without one", async () => {
    const dir = collection();
    const floorEnv = await floorEnvFor(dir, { freePort: async () => 4300 });

    expect({ floorEnv, wrote: existsSync(envPath(dir)) }).toEqual({
      floorEnv: { port: 4300, token: expect.stringMatching(/^[0-9a-f]{64}$/), file: envPath(dir) },
      wrote: false,
    });
  });

  it("writes the two lines of the floor env it is given", async () => {
    const dir = collection();

    await saveFloorEnv({ port: 4300, token: TOKEN, file: envPath(dir) });

    expect(envText(dir)).toEqual(envLines(4300));
  });

  it("answers the same port and token without asking for a free port when floor.env exists", async () => {
    const dir = collection();
    const first = await floorEnvFor(dir, { freePort: async () => 4300 });
    const { freePort, asked } = countingFreePort(4400);

    await saveFloorEnv(first);

    const second = await floorEnvFor(dir, { freePort });

    expect({ second, freePortCalls: asked() }).toEqual({ second: first, freePortCalls: 0 });
  });

  it("uses the given port 4500 without asking for a free port on a collection without floor.env", async () => {
    const dir = collection();
    const { freePort, asked } = countingFreePort(4400);

    const floorEnv = await floorEnvFor(dir, { port: 4500, freePort });

    expect({ port: floorEnv.port, wrote: existsSync(envPath(dir)), freePortCalls: asked() }).toEqual({ port: 4500, wrote: false, freePortCalls: 0 });
  });

  it("answers the given port 4600 with the stored token and leaves the stored port 4100 in floor.env", async () => {
    const dir = collection({ "floor.env": envLines(4100) });

    const floorEnv = await floorEnvFor(dir, { port: 4600, freePort: async () => 4400 });

    expect({ floorEnv, text: envText(dir) }).toEqual({ floorEnv: { port: 4600, token: TOKEN, file: envPath(dir) }, text: envLines(4100) });
  });

  it("replaces the stored port 4100 with 4600 and keeps the token when the floor env is saved", async () => {
    const dir = collection({ "floor.env": envLines(4100) });

    await saveFloorEnv(await floorEnvFor(dir, { port: 4600, freePort: async () => 4400 }));

    expect(envText(dir)).toEqual(envLines(4600));
  });

  it("keeps the stored port 4100 when the given port is the same", async () => {
    const dir = collection({ "floor.env": envLines(4100) });

    const floorEnv = await floorEnvFor(dir, { port: 4100, freePort: async () => 4400 });

    expect({ floorEnv, text: envText(dir) }).toEqual({ floorEnv: { port: 4100, token: TOKEN, file: envPath(dir) }, text: envLines(4100) });
  });

  it("adopts the token of test-floor.json when no floor.env exists", async () => {
    const dir = collection({ "test-floor.json": JSON.stringify({ token: OLDER_TOKEN }) });

    const floorEnv = await floorEnvFor(dir, { freePort: async () => 4300 });

    await saveFloorEnv(floorEnv);

    expect({ token: floorEnv.token, text: envText(dir) }).toEqual({ token: OLDER_TOKEN, text: envLines(4300, OLDER_TOKEN) });
  });

  it("keeps the token of floor.env when test-floor.json holds another", async () => {
    const dir = collection({ "floor.env": envLines(4100), "test-floor.json": JSON.stringify({ token: OLDER_TOKEN }) });

    const floorEnv = await floorEnvFor(dir, { freePort: async () => 4400 });

    expect(floorEnv.token).toEqual(TOKEN);
  });

  it("makes a fresh token when test-floor.json is a folder", async () => {
    const dir = collection();
    mkdirSync(join(dir, ".floor-studio", "test-floor.json"));

    const floorEnv = await floorEnvFor(dir, { freePort: async () => 4300 });

    await saveFloorEnv(floorEnv);

    expect({ port: floorEnv.port, token: floorEnv.token, wrote: envText(dir) === envLines(4300, floorEnv.token) }).toEqual({
      port: 4300,
      token: expect.stringMatching(/^[0-9a-f]{64}$/),
      wrote: true,
    });
  });
});
