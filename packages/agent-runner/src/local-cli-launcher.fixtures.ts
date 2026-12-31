import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { afterEach, beforeEach, vi } from "vitest";
import type { EndedAgent } from "./agent-launcher.js";
import { LocalCliLauncher, type LocalCliLauncherOptions } from "./local-cli-launcher.js";

export interface FloorPost {
  visitId: string;
  authorization: string | undefined;
  body: unknown;
}

export interface FakeCli {
  lines?: string[];
  errorLines?: string[];
  exitCode?: number;
  lingerMs?: number;
  savesPid?: boolean;
  /** A file every start appends its pid to, so that two CLIs in one folder are told apart. */
  startsLog?: string;
  savesStdin?: boolean;
  printsWhatItSaw?: boolean;
  writes?: Record<string, string>;
  reads?: string[];
  executable?: string;
}

export const GEMINI_SETTINGS = { model: "gemini-2.5-pro", prompt: "hi", image: "unused" };
export const OPENCODE_SETTINGS = { model: "opencode/qwen3", prompt: "hi", image: "unused" };
export const LIFECYCLE_SUCCEEDED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };
export const lifecycleFailed = (exitCode: number): object => ({ kind: "lifecycle", phase: "agent", status: "failed", exitCode });

export const REPO_URL = "https://github.com/acme/app";
export const repoNeed = (path = "repo"): VisitBrief["needs"] => [{ name: "repo", kind: "git", path, repoUrl: REPO_URL, ref: "main", access: "read" }];
export const initFailure = (reason: string): object => ({ kind: "lifecycle", phase: "init", status: "failed", reason });

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

export const sha256Of = (text: string): string => createHash("sha256").update(text).digest("hex");
export const pause = (millis: number): Promise<void> => new Promise((passed) => setTimeout(passed, millis));

const DEFAULT_ANSWER = 202;

export interface LauncherHarness {
  posts: FloorPost[];
  sequence: unknown[];
  uploads: string[];
  servedBlobs: Map<string, string>;
  checkouts: Map<string, string>;
  gitAndGh: boolean;
  answerWith: number;
  blobsAnswerWith: number | undefined;
  blobsDropConnection: boolean;
  refusedUploads: Set<string>;
  refusedEvents: Set<string>;
  firstAnswerWith: number | undefined;
  firstAnswerDelayMs: number;
  floorUrl: string;
  root: string;
  tempDir: (prefix: string) => string;
  installFakeClaude: (cli?: FakeCli) => void;
  briefWith: (overrides?: Partial<VisitBrief>) => VisitBrief;
  /** Everything posted, the leading prompt included. */
  bodies: () => unknown[];
  /** What the CLI and its end posted: the posts after the leading prompt. */
  cliBodies: () => unknown[];
  endPosted: (count?: number) => Promise<void>;
  endedAgents: () => Promise<EndedAgent[]>;
  useLauncher: (permission: LocalCliLauncherOptions["permission"]) => void;
  launch: LocalCliLauncher["launch"];
  abort: LocalCliLauncher["abort"];
  stop: LocalCliLauncher["stop"];
  pidOf: (visitId: string) => Promise<number>;
  listEnded: LocalCliLauncher["ended"];
}

interface Rig extends LauncherHarness {
  launcher: LocalCliLauncher;
}

/** Call inside a describe: a launcher, the floor it reports to and a fake agent CLI on PATH, rebuilt around every test. */
export function useLauncherHarness(): LauncherHarness {
  const tempDirs: string[] = [];
  const rig = newRig(tempDirs);
  let floor: Server;

  beforeEach(async () => {
    resetRig(rig);
    floor = createServer((request, response) => answerFloor(rig, request, response));
    await new Promise<void>((listening) => floor.listen(0, "127.0.0.1", listening));
    rig.floorUrl = `http://127.0.0.1:${(floor.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    const closed = new Promise((stopped) => floor.close(stopped));
    floor.closeAllConnections();
    await closed;
    tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });

  return rig;
}

function newRig(tempDirs: string[]): Rig {
  const tempDir = tempDirMaker(tempDirs);
  const rig: Rig = {
    ...freshFloorState(),
    root: "",
    launcher: new LocalCliLauncher({ root: "", permission: "acceptEdits", gitAndGh: false, checkoutOf: () => undefined }),
    tempDir,
    installFakeClaude: (cli = {}) => installFakeCli(tempDir("launcher-bin-"), cli),
    briefWith: (overrides = {}) => briefFor(rig.floorUrl, overrides),
    bodies: () => rig.sequence,
    cliBodies: () => rig.posts.map((post) => post.body),
    endPosted: (count = 1) => waitForEndPost(rig, count),
    endedAgents: () => waitForEndedAgent(rig),
    useLauncher: (permission) => {
      rig.launcher = new LocalCliLauncher({ root: rig.root, permission, gitAndGh: rig.gitAndGh, checkoutOf: (repoUrl) => rig.checkouts.get(repoUrl) });
    },
    launch: (visitId, brief) => rig.launcher.launch(visitId, brief),
    abort: (visitId) => rig.launcher.abort(visitId),
    stop: () => rig.launcher.stop(),
    pidOf: (visitId) => waitForPid(join(rig.root, visitId, "pid")),
    listEnded: () => rig.launcher.ended(),
  };

  return rig;
}

function freshFloorState() {
  return {
    posts: [],
    sequence: [],
    uploads: [],
    servedBlobs: new Map<string, string>(),
    checkouts: new Map<string, string>(),
    gitAndGh: false,
    answerWith: DEFAULT_ANSWER,
    blobsAnswerWith: undefined,
    blobsDropConnection: false,
    refusedUploads: new Set<string>(),
    refusedEvents: new Set<string>(),
    firstAnswerWith: undefined,
    firstAnswerDelayMs: 0,
    floorUrl: "",
  };
}

function tempDirMaker(tempDirs: string[]): (prefix: string) => string {
  return (prefix) => {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), prefix));
    tempDirs.push(dir);

    return dir;
  };
}

function resetRig(rig: Rig): void {
  rig.posts.length = 0;
  rig.sequence.length = 0;
  rig.uploads.length = 0;
  rig.servedBlobs.clear();
  rig.checkouts.clear();
  rig.gitAndGh = false;
  rig.answerWith = DEFAULT_ANSWER;
  rig.blobsAnswerWith = undefined;
  rig.blobsDropConnection = false;
  rig.refusedUploads.clear();
  rig.refusedEvents.clear();
  rig.firstAnswerWith = undefined;
  rig.firstAnswerDelayMs = 0;
  rig.root = rig.tempDir("launcher-root-");
  rig.useLauncher("acceptEdits");
}

function answerFloor(rig: Rig, request: IncomingMessage, response: ServerResponse): void {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => answerToRequest(rig, request, response, Buffer.concat(chunks)));
}

function answerToRequest(rig: Rig, request: IncomingMessage, response: ServerResponse, body: Buffer): void {
  const url = request.url ?? "";
  if (isDroppedBlobRead(rig, request)) return void request.socket.destroy();
  const blobAnswer = answerToBlobRequest(rig, request.method, url, body);
  if (blobAnswer) return void response.writeHead(blobAnswer.status, { "content-type": "application/json" }).end(blobAnswer.body);
  const { status, delayMs } = recordSinkPost(rig, request, body);
  setTimeout(() => response.writeHead(status).end(), delayMs);
}

function recordSinkPost(rig: Rig, request: IncomingMessage, body: Buffer): { status: number; delayMs: number } {
  const visitId = /^\/station-runs\/([^/]+)\/sink$/.exec(request.url ?? "")?.[1] ?? "";
  const postsBefore = rig.posts.length;
  const posted: unknown = JSON.parse(body.toString("utf8"));
  rig.sequence.push(posted);
  if ((posted as { kind?: string }).kind === "prompt") return { status: DEFAULT_ANSWER, delayMs: 0 };
  rig.posts.push({ visitId, authorization: request.headers.authorization, body: posted });

  return isRefusedEvent(rig, posted) ? { status: 500, delayMs: 0 } : answerToPost(rig, postsBefore);
}

function isDroppedBlobRead(rig: Rig, request: IncomingMessage): boolean {
  return rig.blobsDropConnection && request.method === "GET" && (request.url ?? "").startsWith("/blobs/");
}

function isRefusedEvent(rig: Rig, posted: unknown): boolean {
  return rig.refusedEvents.has((posted as { event?: string }).event ?? "");
}

function answerToPost(rig: Rig, postsBefore: number): { status: number; delayMs: number } {
  if (postsBefore > 0) return { status: rig.answerWith, delayMs: 0 };

  return { status: rig.firstAnswerWith ?? rig.answerWith, delayMs: rig.firstAnswerDelayMs };
}

function answerToBlobRequest(rig: Rig, method: string | undefined, url: string, body: Buffer): { status: number; body: string } | undefined {
  if (rig.blobsAnswerWith !== undefined && url.startsWith("/blobs")) return { status: rig.blobsAnswerWith, body: "{}" };

  return answerToHealthyBlobRequest(rig, method, url, body);
}

function answerToHealthyBlobRequest(rig: Rig, method: string | undefined, url: string, body: Buffer): { status: number; body: string } | undefined {
  if (method === "POST" && url === "/blobs") return answerToUpload(rig, body);
  if (method !== "GET" || !url.startsWith("/blobs/")) return undefined;
  const served = rig.servedBlobs.get(url);

  return served === undefined ? { status: 404, body: "{}" } : { status: 200, body: served };
}

function answerToUpload(rig: Rig, body: Buffer): { status: number; body: string } {
  const text = body.toString("utf8");
  if (rig.refusedUploads.has(text)) return { status: 500, body: "{}" };
  rig.uploads.push(text);

  return { status: 200, body: JSON.stringify({ hash: `sha256-${sha256Of(text)}`, size: body.length }) };
}

function installFakeCli(bin: string, cli: FakeCli): void {
  const { executable = "claude", ...behavior } = cli;
  const config = { lines: [], errorLines: [], exitCode: 0, lingerMs: 0, savesPid: false, savesStdin: false, printsWhatItSaw: false, writes: {}, reads: [], ...behavior };
  writeFileSync(join(bin, executable), fakeCliScript(config), { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
}

function fakeCliScript(config: object): string {
  return `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const config = ${JSON.stringify(config)};
if (config.savesPid) fs.writeFileSync("pid", String(process.pid));
if (config.startsLog) fs.appendFileSync(config.startsLog, process.pid + "\\n");
const stdin = config.savesStdin || config.printsWhatItSaw ? fs.readFileSync(0, "utf8") : "";
if (config.savesStdin) fs.writeFileSync("stdin.txt", stdin);
const files = Object.fromEntries(config.reads.map((file) => [file, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null]));
if (config.printsWhatItSaw) console.log(JSON.stringify({ type: "seen", prompt: stdin, argv: process.argv.slice(2), cwd: process.cwd(), files }));
Object.entries(config.writes).forEach(([file, text]) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); });
config.errorLines.forEach((line) => console.error(line));
config.lines.forEach((line) => console.log(line));
setTimeout(() => process.exit(config.exitCode), config.lingerMs);
`;
}

function briefFor(floorUrl: string, overrides: Partial<VisitBrief>): VisitBrief {
  return {
    visitId: "v1",
    runId: "run-1",
    lineId: "triage",
    nodeId: "read",
    iteration: 1,
    floorBaseUrl: floorUrl,
    token: "visit-token-abc",
    deadlineMinutes: 20,
    settings: { model: "claude-sonnet-4-6", prompt: "Look around", image: "unused" },
    needs: [],
    produces: [],
    conversation: { mode: "new", save: false },
    ...overrides,
  };
}

async function waitForEndPost(rig: Rig, count: number): Promise<void> {
  await vi.waitFor(
    () => {
      const ends = rig.bodies().filter((body) => (body as { kind?: string }).kind === "lifecycle");
      if (ends.length < count) throw new Error("end not posted yet");
    },
    { timeout: 8000 },
  );
}

async function waitForEndedAgent(rig: Rig): Promise<EndedAgent[]> {
  return vi.waitFor(async () => {
    const agents = await rig.launcher.ended();
    if (agents.length === 0) throw new Error("no ended agent yet");

    return agents;
  });
}

async function waitForPid(file: string): Promise<number> {
  return vi.waitFor(() => {
    const pid = Number(readFileSync(file, "utf8"));
    if (!pid) throw new Error("pid not saved yet");

    return pid;
  });
}
