// For the live channel's tests: a real socket to a floor that really listens, and what it was sent until it closed.
import { once } from "node:events";
import type { Server } from "@hapi/hapi";
import { WebSocket } from "ws";
import type { Deps } from "../deps.js";
import { workStarted } from "../test-fixtures.js";
import { SERVICE_TOKEN } from "../test-server.js";

export const FIXED_NOW = new Date("2026-01-01T00:00:00Z");
const PATIENCE_MS = 5000;
const NEVER_CLOSED = 0;

export interface Told {
  type: string;
  seq?: number;
  [field: string]: unknown;
}

export interface Watched {
  socket: WebSocket;
  frames: Told[];
  /** The code the floor closed with; 0 if it has not closed in five seconds. */
  closed: Promise<number>;
  /** The first frame of this type, from the start or once it comes; null if it has not come in five seconds. */
  told(type: string): Promise<Told | null>;
}

export interface Watching {
  floor: Server;
  runId: string;
  /** null asks with no cursor at all. */
  after?: string | null;
  token?: string;
}

export interface CaughtUp {
  runId: string;
  visitId: string;
  watched: Watched;
}

/** A run of the work line, watched from its start by a viewer that has caught up. */
export async function caughtUpOn(floor: Server, deps: Deps): Promise<CaughtUp> {
  const started = await workStarted(deps);
  const watched = watch({ floor, runId: started.runId });

  await watched.told("caught_up");

  return { ...started, watched };
}

export function watch(watching: Watching): Watched {
  const { floor, runId, after = "0", token = SERVICE_TOKEN } = watching;

  const query = after === null ? "" : `?after=${after}`;

  return recording(`ws://localhost:${floor.info.port}/assembly-runs/${runId}/live${query}`, token);
}

/** The floor-wide socket, which tells of every run by id. */
export function watchFloor(watching: { floor: Server; token?: string }): Watched {
  const { floor, token = SERVICE_TOKEN } = watching;

  return recording(`ws://localhost:${floor.info.port}/assembly-runs/live`, token);
}

/** A floor watch already open and past its first `resync`, so whatever it is told next happened after it connected. */
export async function listeningToFloor(floor: Server): Promise<Watched> {
  const watched = watchFloor({ floor });

  await once(watched.socket, "open");
  await watched.told("resync");

  return watched;
}

function recording(url: string, token: string): Watched {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const socket = new WebSocket(url, { headers });
  const frames: Told[] = [];
  const waiting: { type: string; tell: (frame: Told) => void }[] = [];

  socket.on("message", (said: Buffer) => {
    const frame = JSON.parse(said.toString()) as Told;

    frames.push(frame);
    waiting.filter((waited) => waited.type === frame.type).forEach((waited) => waited.tell(frame));
  });

  return { socket, frames, closed: closedOf(socket), told: (type) => toldOf(type, { frames, waiting }) };
}

function closedOf(socket: WebSocket): Promise<number> {
  return new Promise((resolve) => {
    socket.on("close", (code) => resolve(code));
    socket.on("error", () => undefined);
    setTimeout(() => resolve(NEVER_CLOSED), PATIENCE_MS).unref();
  });
}

interface Heard {
  frames: Told[];
  waiting: { type: string; tell: (frame: Told) => void }[];
}

function toldOf(type: string, heard: Heard): Promise<Told | null> {
  const already = heard.frames.find((frame) => frame.type === type);

  if (already) return Promise.resolve(already);

  return new Promise((resolve) => {
    heard.waiting.push({ type, tell: resolve });
    setTimeout(() => resolve(null), PATIENCE_MS).unref();
  });
}

/** "served" for a viewer that caught up, else the code the floor closed it with. */
export function answerTo(viewer: Watched): Promise<string> {
  const served = viewer.told("caught_up").then((frame) => (frame ? "served" : "nothing"));

  return Promise.race([served, viewer.closed.then(String)]);
}

export function typesOf(watched: Watched): string[] {
  return watched.frames.map((frame) => `${frame.seq ?? ""} ${frame.type}`.trim());
}
