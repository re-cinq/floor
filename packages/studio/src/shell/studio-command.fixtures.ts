import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { parseEnv } from "node:util";
import { vi } from "vitest";
import { STORE_FOLDER } from "../backend/store-folder.js";
import { openClient, type Client } from "../backend/studio.fixtures.js";
import type { ServerFrame } from "../protocol.js";
import { closeServer, listenOnLoopback } from "./loopback-server.js";
import { studioCommand, type RunningStudio, type Shell } from "./studio-command.js";

export const WAIT_MS = 5000;
export const running: RunningStudio[] = [];

export async function closeStarted(holders: Server[]): Promise<void> {
  await Promise.all([...running.splice(0).map((studio) => studio.close()), ...holders.splice(0).map(closeServer)]);
}

export async function heldPort(holders: Server[]): Promise<number> {
  const holder = createServer();

  holders.push(holder);

  return listenOnLoopback(holder, 0);
}

const listeningServers = (): number => process.getActiveResourcesInfo().filter((resource) => resource === "TCPServerWrap").length;

const SETTLE_MS = 50;

export async function settledServerCount(): Promise<number> {
  await new Promise((settled) => setTimeout(settled, SETTLE_MS));

  return listeningServers();
}

export function serversClosedTo(count: number): Promise<boolean> {
  return vi.waitFor(() => listeningServers() <= count || Promise.reject(new Error("servers still listening"))).catch(() => false);
}

export async function startedStudio(argv: string[], shell: Shell) {
  const outcome = await studioCommand(argv, shell);

  if (!("running" in outcome)) throw new Error("the studio did not start");
  running.push(outcome.running);
  const { hash, origin } = new URL(outcome.running.pageUrl);

  return { running: outcome.running, origin, fragment: new URLSearchParams(hash.slice(1)) };
}

export function collected() {
  const out: string[] = [];
  const err: string[] = [];

  return { out, err, shell: { out: (line: string) => out.push(line), err: (line: string) => err.push(line), pageDir: join(tmpdir(), "no-built-page-here"), openBrowser: () => undefined, pageWaitMs: 3000 } };
}

export function printedExport(collectionDir: string, name: string): string | undefined {
  return parseEnv(readFileSync(join(collectionDir, STORE_FOLDER, "floor.env"), "utf8"))[name];
}

export async function floorConnectionAnswer({ fragment, origin }: { fragment: URLSearchParams; origin: string }): Promise<ServerFrame> {
  const client = await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin });

  await client.next();
  client.send({ id: "c1", type: "floor.connection" });

  return client.next();
}

export function recordingClient(client: Client) {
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

export async function resultOf(client: Pick<Client, "nextOfType">, id: string): Promise<unknown> {
  const frame = await client.nextOfType("result");

  return frame.id === id ? frame.result : resultOf(client, id);
}
