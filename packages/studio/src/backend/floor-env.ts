// The floor.env of a collection: the URL and service token of its embedded floor, kept in the studio folder so a worker's settings survive a restart. Deciding them writes nothing; saveFloorEnv writes them once the floor is up.
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { LOOPBACK } from "../shell/loopback-server.js";
import { parseJsonText } from "./parse-json-text.js";
import { storeFolderIn } from "./store-folder.js";

export const FLOOR_ENV_FILE = "floor.env";

const TOKEN_BYTES = 32;
const MAX_PORT = 65535;
const URL_PATTERN = new RegExp(`^http://${LOOPBACK.replaceAll(".", "\\.")}:(\\d+)$`);

export interface FloorSettings {
  port: number;
  token: string;
}

export interface FloorEnv extends FloorSettings {
  file: string;
}

export interface FloorEnvOptions {
  /** The port to serve on; without it the stored one, or a free one the first time. */
  port?: number;
  freePort: () => Promise<number>;
}

export async function floorEnvFor(collectionDir: string, { port, freePort }: FloorEnvOptions): Promise<FloorEnv> {
  const store = await storeFolderIn(collectionDir);
  const file = join(store, FLOOR_ENV_FILE);
  const stored = await readStored(file);

  return { port: port ?? stored?.port ?? (await freePort()), token: await decideToken(stored, store), file };
}

export function saveFloorEnv({ file, port, token }: FloorEnv): Promise<void> {
  return writeFile(file, `FLOOR_API_URL=http://${LOOPBACK}:${port}\nFLOOR_SERVICE_TOKEN=${token}\n`);
}

async function decideToken(stored: FloorSettings | undefined, store: string): Promise<string> {
  return stored?.token ?? (await legacyToken(store)) ?? randomBytes(TOKEN_BYTES).toString("hex");
}

async function readStored(file: string): Promise<FloorSettings | undefined> {
  const text = await readText(file);

  return text === undefined ? undefined : parseStored(file, text);
}

function readText(file: string): Promise<string | undefined> {
  return readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
}

function parseStored(file: string, text: string): FloorSettings {
  const { FLOOR_API_URL: url = "", FLOOR_SERVICE_TOKEN: token = "" } = parseEnv(text);
  const port = portIn(url);
  const wrong = wrongPart({ url, port, token });

  enforce(wrong === undefined, `${file} is not a floor.env the studio wrote: ${wrong}; delete it to get a new one`);

  return { port, token };
}

/** The port of a floor URL, or 0 when the URL is not one the studio writes. */
function portIn(url: string): number {
  const port = Number(URL_PATTERN.exec(url)?.[1]);

  return port >= 1 && port <= MAX_PORT ? port : 0;
}

function wrongPart({ url, port, token }: { url: string; port: number; token: string }): string | undefined {
  if (!url) return "FLOOR_API_URL is missing";
  if (!port) return `FLOOR_API_URL must be http://${LOOPBACK}:<port> with a port from 1 to ${MAX_PORT}, not ${url}`;
  if (!token) return "FLOOR_SERVICE_TOKEN is missing";

  return undefined;
}

async function legacyToken(store: string): Promise<string | undefined> {
  const text = await readText(join(store, "test-floor.json")).catch(() => undefined);
  const legacy = parseJsonText<{ token?: unknown }>(text ?? "");

  return typeof legacy?.token === "string" && legacy.token ? legacy.token : undefined;
}
