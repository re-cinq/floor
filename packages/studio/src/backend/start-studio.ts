// The backend: one WebSocket server on the loopback address, a token and an origin check at the upgrade, a handler table for requests, and a watcher that pushes the collection again when a file changes.
import { randomBytes } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { basename, join } from "node:path";
import type { Duplex } from "node:stream";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { hostKeysIn, readAgentFile } from "@re-cinq/floor-pipeline";
import { WebSocket, WebSocketServer } from "ws";
import type { RunPicks } from "./embedded-agents.js";
import { PROTOCOL_VERSION, type ServerFrame } from "../protocol.js";
import type { CollectionView } from "../view.js";
import { upgradeRefusal, type UpgradeRefusal } from "./guard.js";
import { editedAgentText, textVersion, withOneNewline, type AgentEdit } from "./agent-file-text.js";
import { LOOPBACK, listenOnLoopback } from "../shell/loopback-server.js";
import { openOnDesktop } from "../shell/open-browser.js";
import { fixtureFilesIn } from "./fixture-files.js";
import { runFilesIn } from "./run-files.js";
import { answerFrame, type StudioContext } from "./requests.js";
import { readCollectionView } from "./read-collection-view.js";
import { watchCollection } from "./watcher.js";
import { floorVisitsOf, type ReportFromWorker, type StartFromVisit, workerReportOf, workerStartOf } from "./floor-visits.js";
import type { FloorVisits } from "./floor-brief-route.js";
import { followRememberedRuns } from "./follow-remembered-runs.js";
import { createDispatchQueue, type DispatchQueue } from "../test-floor/dispatch-queue.js";

const MAX_FRAME_BYTES = 4_194_304;
const TOKEN_BYTES = 32;
const GOING_AWAY = 1001;
const UPGRADE_REQUIRED = 426;

export interface StudioOptions {
  dir: string;
  /** 0 picks a free port. */
  port: number;
  hostKeys: readonly string[];
  /** The Origin of each page that may open the socket. A client that sends none is let in with the token. */
  origins?: readonly string[];
  /** Environment laid over the studio's own for each process a run starts. */
  runEnv?: Record<string, string>;
  /** Opens a run folder; the desktop opens it when none is given. */
  openFolder?: (path: string) => void;
  /** How long the folder stays quiet before the collection is pushed again; the watcher's own default when none is given. */
  watchDebounceMs?: number;
}

export interface Studio {
  /** `ws://127.0.0.1:<port>`: the real port, the token not in it. */
  url: string;
  token: string;
  /** The sockets that passed the token and origin check and are still open. */
  pageCount(): number;
  /** The waiting visits of the test runs, for the test floor to answer briefs from. */
  floorVisits: FloorVisits;
  /** The queue of work the test floor hands to custom stations. */
  testFloor: DispatchQueue;
  /** Pushes the state of the test run of each floor visit, after its dispatch changed. */
  dispatchChanged(floorVisitIds: string[]): void;
  /** Hands a worker's report to the test run that owns the visit. */
  reportFromWorker: ReportFromWorker;
  startFromVisit: StartFromVisit;
  /** Tells the pages where the floor listens, once it does; the test floor unless `embedded` says it is the real embedded one. */
  serveFloor(connection: { url: string; token: string; embedded?: boolean; onWarning: (message: string) => void }): Promise<void>;
  /** What the embedded agents pick up for the floor's run; none for a run the studio did not start. */
  picksOfRun(runId: string): RunPicks | undefined;
  close(): Promise<void>;
}

export async function startStudio(options: StudioOptions): Promise<Studio> {
  const { dir, origins = [] } = options;

  enforce((await stat(dir).catch(() => undefined))?.isDirectory(), `${dir} is not a directory`);
  const token = randomBytes(TOKEN_BYTES).toString("hex");
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  const context = contextOf(options, sockets);
  const server = createServer(refuseHttp);

  server.on("upgrade", (request, socket, head) => {
    const refusal = upgradeRefusal({ url: request.url, origin: request.headers.origin, token, origins });

    if (refusal) return void refuseUpgrade(socket, refusal);
    sockets.handleUpgrade(request, socket, head, (opened) => sockets.emit("connection", opened, request));
  });
  sockets.on("connection", (socket) => serve(socket, context));
  const watcher = watchCollection(dir, () => void pushCollection(sockets, context.readCollection), options.watchDebounceMs);

  const port = await listenOnLoopback(server, options.port);

  return {
    url: `ws://${LOOPBACK}:${port}`,
    token,
    pageCount: () => sockets.clients.size,
    ...floorSideOf(context),
    close: () => closed({ watcher, sockets, server, context }),
  };
}

function contextOf({ dir, hostKeys, runEnv, openFolder }: StudioOptions, sockets: WebSocketServer): StudioContext {
  return {
    readCollection: () => readCollectionView(dir, hostKeys),
    writeAgent: (file, edit) => writeAgentFile({ dir, hostKeys, file, edit }),
    writeExtra: (file, edit) => writeExtraFile(join(dir, file), edit),
    ...fixtureFilesIn(dir),
    ...runFilesIn(dir),
    hostKeys,
    warn: () => undefined,
    picks: new Map(),
    floorRuns: new Map(),
    runs: new Map(),
    collectionDir: dir,
    testRuns: new Map(),
    testFloor: createDispatchQueue(() => new Date()),
    runEnv,
    broadcast: (frame) => sockets.clients.forEach((socket) => send(socket, frame)),
    openFolder: openFolder ?? openOnDesktop,
  };
}

async function writeAgentFile({ dir, hostKeys, file, edit }: { dir: string; hostKeys: readonly string[]; file: string; edit: AgentEdit }): Promise<void> {
  const path = join(dir, file);
  const text = editedAgentText(file, await readFile(path, "utf8"), edit);

  readAgentFile(basename(file, ".md"), text, [...hostKeys, ...(await hostKeysIn(dir))]);
  await writeFile(path, text);
}

function floorSideOf(context: StudioContext): Pick<Studio, "floorVisits" | "testFloor" | "dispatchChanged" | "reportFromWorker" | "startFromVisit" | "serveFloor" | "picksOfRun"> {
  return {
    floorVisits: floorVisitsOf(context.testRuns),
    testFloor: context.testFloor,
    dispatchChanged: (floorVisitIds) => changedRunsOf(context, floorVisitIds),
    reportFromWorker: workerReportOf(context.testRuns),
    startFromVisit: workerStartOf(context),
    serveFloor: async ({ embedded, onWarning, ...connection }) => {
      context.floorConnection = connection;
      context.embeddedFloor = embedded === true;
      context.warn = onWarning;
      if (embedded) await followRememberedRuns(context, connection);
    },
    picksOfRun: (runId) => context.picks.get(runId),
  };
}

function changedRunsOf({ testRuns, broadcast }: StudioContext, floorVisitIds: string[]): void {
  const touched = [...testRuns.values()].filter((session) => floorVisitIds.some((floorVisitId) => session.floorVisit(floorVisitId)));

  touched.forEach((session) => broadcast({ type: "test.changed", run: session.id, state: session.state() }));
}

async function writeExtraFile(path: string, { text, version }: { text: string; version: string }): Promise<void> {
  enforce(version === textVersion(await readFile(path, "utf8")), `${basename(path)} changed on disk since it was read`);
  await writeFile(path, withOneNewline(text));
}

function refuseHttp(...given: [IncomingMessage, ServerResponse]): void {
  const [, response] = given;

  response.writeHead(UPGRADE_REQUIRED, { "Content-Type": "text/plain" });
  response.end("this is a WebSocket backend: open a socket with the launch token\n");
}

function refuseUpgrade(socket: Duplex, { status, reason }: UpgradeRefusal): void {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
}

function serve(socket: WebSocket, context: StudioContext): void {
  send(socket, { type: "hello", version: PROTOCOL_VERSION });
  // ws closes the socket itself (1009 on an oversized frame); the listener only keeps the error from going unhandled.
  socket.on("error", () => undefined);
  socket.on("message", (frame) => void answerFrame(frame.toString(), context).then((answer) => send(socket, answer)));
}

function send(socket: WebSocket, frame: ServerFrame): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
}

async function pushCollection(sockets: WebSocketServer, readCollection: () => Promise<CollectionView>): Promise<void> {
  const frame: ServerFrame = await readCollection().then(
    (collection): ServerFrame => ({ type: "collection", collection }),
    (error: Error): ServerFrame => ({ type: "refused", reason: error.message }),
  );

  sockets.clients.forEach((socket) => send(socket, frame));
}

async function closed({ watcher, sockets, server, context }: { watcher: { close(): void }; sockets: WebSocketServer; server: ReturnType<typeof createServer>; context: StudioContext }): Promise<void> {
  watcher.close();
  context.runs.forEach((record) => record.process?.cancel());
  context.floorRuns.forEach((followed) => followed.stop());
  sockets.clients.forEach((socket) => socket.close(GOING_AWAY, "the studio is stopping"));
  await new Promise<void>((resolve) => sockets.close(() => resolve()));
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
