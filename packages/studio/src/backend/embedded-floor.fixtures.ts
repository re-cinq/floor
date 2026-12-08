import { connect, createServer, type Server, type Socket } from "node:net";
import type { LineBody, StationBody, VisitView } from "@re-cinq/floor-contracts";
import { type EmbeddedFloor, startEmbeddedFloor } from "./embedded-floor.js";

export const LOCAL_HOST = "127.0.0.1";
export const SERVICE_TOKEN = "embedded-service-token";
export const VISIT_TOKEN_SECRET = "embedded-visit-token-secret";
const REQUEST_TIMEOUT_MS = 5000;
const NO_CONTENT = 204;

export async function vacantPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((listening) => probe.listen(0, LOCAL_HOST, listening));
  const { port } = probe.address() as { port: number };
  await new Promise((closed) => probe.close(closed));

  return port;
}

export interface RelayedFloor {
  url: string;
  liveWatches: () => number;
  close: () => Promise<void>;
}

/** A TCP relay in front of the floor that keeps the sockets that asked for a websocket upgrade, the floor's live watch connections. With `holdWatches` it never forwards that upgrade, so the floor sends no frame. */
export async function relayedFloor(floor: Pick<EmbeddedFloor, "url">, { holdWatches = false }: { holdWatches?: boolean } = {}): Promise<RelayedFloor> {
  const { port: floorPort } = new URL(floor.url);
  const watching = new Set<Socket>();
  const open = new Set<Socket>();
  const relay: Server = createServer((incoming) => {
    open.add(incoming);
    incoming.on("close", () => {
      open.delete(incoming);
      watching.delete(incoming);
    });
    relayTo(Number(floorPort), incoming, (chunk) => {
      const isUpgrade = /upgrade: websocket/i.test(chunk.toString("latin1"));

      if (isUpgrade) watching.add(incoming);

      return !isUpgrade || !holdWatches;
    });
  });

  await new Promise<void>((listening) => relay.listen(0, LOCAL_HOST, listening));

  return {
    url: `http://${LOCAL_HOST}:${(relay.address() as { port: number }).port}`,
    liveWatches: () => watching.size,
    close: () => {
      const closing = new Promise<void>((closed) => relay.close(() => closed()));

      for (const socket of open) socket.destroy();

      return closing;
    },
  };
}

/** Pipes both ways between the incoming socket and the floor; `forwards` decides per chunk from the incoming socket. */
function relayTo(floorPort: number, incoming: Socket, forwards: (chunk: Buffer) => boolean): void {
  const outgoing = connect(floorPort, LOCAL_HOST);

  incoming.on("data", (chunk: Buffer) => {
    if (forwards(chunk)) outgoing.write(chunk);
  });
  incoming.on("end", () => outgoing.end());
  incoming.on("close", () => outgoing.destroy());
  incoming.on("error", () => outgoing.destroy());
  outgoing.on("error", () => incoming.destroy());
  outgoing.pipe(incoming);
}

export async function startFloorIn(stateFolder: string): Promise<EmbeddedFloor> {
  return startEmbeddedFloor({ stateFolder, port: await vacantPort(), serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_TOKEN_SECRET });
}

type FloorAddress = Pick<EmbeddedFloor, "url">;

export function call(floor: FloorAddress, route: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const authorization = token ? { authorization: `Bearer ${token}` } : undefined;

  return fetch(`${floor.url}${route}`, { ...init, headers: { ...authorization, ...init.headers }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

export async function readJson<Answer>(floor: EmbeddedFloor, route: string): Promise<Answer> {
  return (await call(floor, route, {}, SERVICE_TOKEN)).json() as Promise<Answer>;
}

export async function postJson<Answer = unknown>(floor: FloorAddress, route: string, body: unknown, token: string = SERVICE_TOKEN): Promise<Answer> {
  const response = await call(floor, route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, token);

  return (response.status === NO_CONTENT ? null : await response.json()) as Answer;
}

export async function visitsOf(floor: EmbeddedFloor, runId: string): Promise<VisitView[]> {
  return (await readJson<{ items: VisitView[] }>(floor, `/station-runs?run=${runId}`)).items;
}

export const AGENT_LINE_BODY: LineBody = { entry: "work", exit: "done", args: {}, nodes: [{ id: "work", station: "worker" }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] };
export const AGENT_STATION_BODY: StationBody = { kind: "agent", agentDefinition: "reviewer", outcomes: ["success"], needs: [], produces: [] };

export async function startAgentRun(floor: FloorAddress, token: string = SERVICE_TOKEN, station: StationBody = AGENT_STATION_BODY): Promise<string> {
  await postJson(floor, "/agent-definitions", { id: "reviewer", settings: { model: "claude-sonnet-4-6", prompt: "Review it.", image: "img:1", timeoutMinutes: 20 } }, token);
  await postJson(floor, "/stations", { id: "worker", ...station }, token);
  await postJson(floor, "/assembly-lines", { id: "agent-line", ...AGENT_LINE_BODY }, token);
  const started = await postJson<{ run: { id: string } }>(floor, "/assembly-lines/agent-line/start", { startItems: {} }, token);

  return started.run.id;
}
