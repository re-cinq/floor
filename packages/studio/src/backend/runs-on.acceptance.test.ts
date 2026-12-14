import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClusterVersions, WorkerClaimView } from "@re-cinq/floor-contracts";
import { agentMarkdown, lineYaml } from "./collection-view.fixtures.js";
import { isExecutable } from "./host-cli.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio, type Client } from "./studio.fixtures.js";

const NEWLINE = String.fromCharCode(10);
const NOW = new Date("2026-12-13T10:00:00.000Z");
const CLAIMED_2S_AGO = "2026-12-13T09:59:58.000Z";
const CLAIMED_60S_AGO = "2026-12-13T09:59:00.000Z";
const EAST_SEEN = "2026-12-13T10:00:00.000Z";
const WEST_SEEN = "2026-12-13T09:59:00.000Z";
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const SCHEMA_VERSION = 12;
const BUDGET_USD = 10;
const SECRET_TOKEN = "secret-floor-token-xyz";

const scratches: string[] = [];
const serversToClose: (() => Promise<void>)[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(async () => {
  vi.useRealTimers();
  await closeStartedStudios();
  await Promise.all(serversToClose.splice(0).map((stop) => stop()));
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("Runs on backend acceptance", () => {
  it("lists floors and clusters from floors.json, marks claims within 10 s live, reports unreachable or unset-token floors, and handles missing or malformed floors.json", async () => {
    const configDir = createConfigFolder();
    const { client, frames } = await openTrackedClient(collectionWithAgentModel("claude-b"));
    const { missingResult, malformed } = await probeMissingAndMalformed(client, configDir);
    const { unaskedFloor, goodFloor, listed } = await probeThreeFloors(client, configDir);

    expect({ missingResult, ...malformed, listed, unaskedRequests: unaskedFloor.requests.length, goodAuthHeaders: goodFloor.requests.map((req) => req.authorization), tokenLeaked: frames.some((raw) => raw.includes(SECRET_TOKEN)) }).toEqual({
      missingResult: { id: "c-missing", type: "result", result: { floors: [] } },
      malformedType: "result",
      malformedFloors: [],
      malformedHasProblem: true,
      listed: {
        id: "c-list",
        type: "result",
        result: {
          floors: [
            { name: "down", problem: "down cannot be reached", clusters: [] },
            { name: "missing-env", problem: "FLOOR_MISSING_TOKEN_UNSET is not set", clusters: [] },
            { name: "prod", clusters: [{ id: "east", live: true, last_seen_at: EAST_SEEN }, { id: "west", live: false, last_seen_at: WEST_SEEN }] },
          ],
        },
      },
      unaskedRequests: 0,
      goodAuthHeaders: expect.arrayContaining([`Bearer ${SECRET_TOKEN}`]),
      tokenLeaked: false,
    });
  });

  it("builds models.list for a cluster sorted by vendor and model with cluster first in sources, marks unoffered models unavailable regardless of PATH, and keeps models available when catalog is null or vendor errors", async () => {
    const configDir = createConfigFolder();
    const floor = await startCatalogFloor();

    vi.stubEnv("FLOOR_PROD_TOKEN", SECRET_TOKEN);
    writeFloorsFile(configDir, [{ name: "prod", url: floor.url, token_env: "FLOOR_PROD_TOKEN" }]);

    const { client } = await openTrackedClient(collectionWithAgentModel("claude-a", "claude-b"), { PATH: pathWithoutAgentClis() });
    const eastReply = await ask(client, { id: "m-east", type: "models.list", runs_on: { floor: "prod", cluster: "east" } });
    const nullReply = await ask(client, { id: "m-null", type: "models.list", runs_on: { floor: "prod", cluster: "null-cat" } });
    const errReply = await ask(client, { id: "m-err", type: "models.list", runs_on: { floor: "prod", cluster: "err-cat" } });
    const unlockedAgentRows = [
      { model: "claude-a", vendor: "claude", sources: ["agent"], efforts: ["low", "medium", "high"] },
      { model: "claude-b", vendor: "claude", sources: ["agent"], efforts: ["low", "medium", "high"] },
    ];

    expect({ eastReply, nullReply, errReply }).toEqual({
      eastReply: {
        id: "m-east",
        type: "result",
        result: expect.objectContaining({
          models: [
            { model: "claude-a", vendor: "claude", sources: ["agent"], efforts: ["low", "medium", "high"], unavailable: "east does not offer it" },
            { model: "claude-b", vendor: "claude", sources: ["cluster", "agent"], efforts: ["low", "medium", "high"] },
            { model: "claude-c", vendor: "claude", sources: ["cluster"], efforts: ["low", "medium", "high"] },
            { model: "gpt-a", vendor: "codex", sources: ["cluster"], efforts: ["low", "medium", "high"] },
          ],
        }),
      },
      nullReply: { id: "m-null", type: "result", result: expect.objectContaining({ models: unlockedAgentRows }) },
      errReply: { id: "m-err", type: "result", result: expect.objectContaining({ models: unlockedAgentRows }) },
    });
  });

  it("saves local or floor/cluster runs_on, refuses invalid text, validates cluster floor and remote repo URL", async () => {
    const configDir = createConfigFolder();
    const dir = collectionWithAgentModel("claude-b");
    const floor = await startHttpFloor({ clusters: [{ id: "east", build: "b1", subsystem: null, models: null, lastSeenAt: EAST_SEEN }], workers: [] });

    vi.stubEnv("FLOOR_PROD_TOKEN", SECRET_TOKEN);
    writeFloorsFile(configDir, [{ name: "prod", url: floor.url, token_env: "FLOOR_PROD_TOKEN" }]);

    const expFolder = seedExperiment(dir, "alpha");
    const { client, frames } = await openTrackedClient(dir);
    const saved = await exerciseSaveAndRead(client, join(expFolder, "experiment.json"));
    const validated = await exerciseValidation(client);

    expect({ ...saved, ...validated, tokenLeaked: frames.some((raw) => raw.includes(SECRET_TOKEN)) }).toEqual({
      badSaveType: "refused",
      badSaveUnchanged: true,
      localSave: { id: "s-local", type: "result", result: { saved: "alpha" } },
      localRunsOn: "local",
      clusterSave: { id: "s-cluster", type: "result", result: { saved: "alpha" } },
      clusterRunsOn: { floor: "prod", cluster: "east" },
      validateLocalRepo: { id: "v-local", type: "result", result: { problems: expect.arrayContaining(["~/src/sample-repo is a local path: a cluster needs a repository it can clone"]) } },
      validateRemoteRepo: { id: "v-remote", type: "result", result: { problems: [] } },
      validateMissingFloor: { id: "v-floor", type: "result", result: { problems: expect.arrayContaining(["floor ghost is not in floors.json"]) } },
      tokenLeaked: false,
    });
  });
});

interface MockFloorSpec { clusters: ClusterVersions[]; workers: WorkerClaimView[] }
interface RecordedRequest { method: string | undefined; url: string | undefined; authorization: string | undefined }

async function probeMissingAndMalformed(client: Client, configDir: string) {
  const missingResult = await ask(client, { id: "c-missing", type: "clusters.list" });

  writeFloorsFile(configDir, "{ not valid json");
  const malformedResult = await ask(client, { id: "c-malformed", type: "clusters.list" });
  const body = malformedResult.result as { floors?: unknown[]; problem?: string } | undefined;

  return { missingResult, malformed: { malformedType: malformedResult.type, malformedFloors: body?.floors, malformedHasProblem: Boolean(body?.problem) } };
}

async function probeThreeFloors(client: Client, configDir: string) {
  const downUrl = await closedPortUrl();
  const unaskedFloor = await startHttpFloor({ clusters: [], workers: [] });
  const goodFloor = await startHttpFloor({
    clusters: [
      { id: "west", build: "b1", subsystem: null, models: null, lastSeenAt: WEST_SEEN },
      { id: "east", build: "b1", subsystem: null, models: null, lastSeenAt: EAST_SEEN },
    ],
    workers: [
      { tag: "cluster:east", claimedBy: "worker-east", lastClaimAt: CLAIMED_2S_AGO },
      { tag: "cluster:west", claimedBy: "worker-west", lastClaimAt: CLAIMED_60S_AGO },
    ],
  });

  vi.stubEnv("FLOOR_DOWN_TOKEN", "down-token");
  vi.stubEnv("FLOOR_PROD_TOKEN", SECRET_TOKEN);
  writeFloorsFile(configDir, [
    { name: "down", url: downUrl, token_env: "FLOOR_DOWN_TOKEN" },
    { name: "missing-env", url: unaskedFloor.url, token_env: "FLOOR_MISSING_TOKEN_UNSET" },
    { name: "prod", url: goodFloor.url, token_env: "FLOOR_PROD_TOKEN" },
  ]);

  return { unaskedFloor, goodFloor, listed: await ask(client, { id: "c-list", type: "clusters.list" }) };
}

function startCatalogFloor() {
  return startHttpFloor({
    clusters: [
      {
        id: "east",
        build: "b1",
        subsystem: null,
        models: {
          refreshedAt: EAST_SEEN,
          vendors: [
            { vendor: "codex", provider: "openai", secretRefs: [], error: "", models: [{ id: "gpt-a", displayName: "GPT A" }] },
            { vendor: "claude", provider: "anthropic", secretRefs: [], error: "", models: [{ id: "claude-c", displayName: "Claude C" }, { id: "claude-b", displayName: "Claude B" }] },
          ],
        },
        lastSeenAt: EAST_SEEN,
      },
      { id: "null-cat", build: "b1", subsystem: null, models: null, lastSeenAt: EAST_SEEN },
      { id: "err-cat", build: "b1", subsystem: null, models: { refreshedAt: EAST_SEEN, vendors: [{ vendor: "claude", provider: "anthropic", secretRefs: [], error: "api key expired", models: [] }] }, lastSeenAt: EAST_SEEN },
    ],
    workers: [],
  });
}

function seedExperiment(dir: string, id: string): string {
  const expFolder = join(dir, "experiments", id);

  mkdirSync(expFolder, { recursive: true });
  writeFileSync(join(expFolder, "experiment.json"), JSON.stringify(baseExperiment("https://example.com/sample-repo.git", "local"), null, 2));

  return expFolder;
}

async function exerciseSaveAndRead(client: Client, expFile: string) {
  const before = readFileSync(expFile, "utf8");
  const badSave = await ask(client, { id: "s-bad", type: "experiment.save", experiment_id: "alpha", experiment: baseExperiment("https://example.com/sample-repo.git", "somewhere") });
  const badSaveUnchanged = before === readFileSync(expFile, "utf8");
  const localSave = await ask(client, { id: "s-local", type: "experiment.save", experiment_id: "alpha", experiment: baseExperiment("https://example.com/sample-repo.git", "local") });
  const readLocal = await ask(client, { id: "r-local", type: "experiment.read", experiment_id: "alpha" });
  const clusterSave = await ask(client, { id: "s-cluster", type: "experiment.save", experiment_id: "alpha", experiment: baseExperiment("https://example.com/sample-repo.git", { floor: "prod", cluster: "east" }) });
  const readCluster = await ask(client, { id: "r-cluster", type: "experiment.read", experiment_id: "alpha" });

  return {
    badSaveType: badSave.type,
    badSaveUnchanged,
    localSave,
    localRunsOn: runsOnOf(readLocal),
    clusterSave,
    clusterRunsOn: runsOnOf(readCluster),
  };
}

function runsOnOf(readReply: Record<string, unknown>): unknown {
  const result = readReply.result as { experiment?: Record<string, unknown> } | undefined;

  return result?.experiment?.["runs_on"];
}

async function exerciseValidation(client: Client) {
  return {
    validateLocalRepo: await ask(client, { id: "v-local", type: "experiment.validate", experiment: baseExperiment("~/src/sample-repo", { floor: "prod", cluster: "east" }) }),
    validateRemoteRepo: await ask(client, { id: "v-remote", type: "experiment.validate", experiment: baseExperiment("https://example.com/sample-repo.git", { floor: "prod", cluster: "east" }) }),
    validateMissingFloor: await ask(client, { id: "v-floor", type: "experiment.validate", experiment: baseExperiment("https://example.com/sample-repo.git", { floor: "ghost", cluster: "east" }) }),
  };
}

async function startHttpFloor(spec: MockFloorSpec): Promise<{ url: string; requests: RecordedRequest[] }> {
  const requests: RecordedRequest[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => serveFloorRequest(spec, requests, request, response));

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  serversToClose.push(() => new Promise((resolve) => server.close(() => resolve())));

  return { url: `http://127.0.0.1:${port}`, requests };
}

function serveFloorRequest(spec: MockFloorSpec, requests: RecordedRequest[], request: IncomingMessage, response: ServerResponse): void {
  requests.push({ method: request.method, url: request.url, authorization: request.headers.authorization });
  const body = routeBody(spec, request.url);

  if (body === undefined) {
    response.writeHead(HTTP_NOT_FOUND);
    response.end();

    return;
  }

  response.writeHead(HTTP_OK, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function routeBody(spec: MockFloorSpec, url: string | undefined): unknown {
  if (url === "/version") return { sha: "dev", schemaVersion: SCHEMA_VERSION, runsLoop: true, clusters: spec.clusters };
  if (url === "/workers") return spec.workers;

  return undefined;
}

async function closedPortUrl(): Promise<string> {
  const server = createServer();

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  await new Promise<void>((resolve) => server.close(() => resolve()));

  return `http://127.0.0.1:${port}`;
}

function createConfigFolder(): string {
  const configHome = mkdtempSync(join(tmpdir(), "studio-runs-on-config-"));

  scratches.push(configHome);
  vi.stubEnv("XDG_CONFIG_HOME", configHome);
  mkdirSync(join(configHome, "floor-studio"), { recursive: true });

  return join(configHome, "floor-studio");
}

function writeFloorsFile(configDir: string, content: unknown): void {
  writeFileSync(join(configDir, "floors.json"), typeof content === "string" ? content : JSON.stringify(content, null, 2));
}

function pathWithoutAgentClis(): string {
  const directories = (process.env.PATH ?? "").split(delimiter).filter(Boolean);

  return directories.filter((directory) => !["claude", "codex", "gemini"].some((cli) => isExecutable(join(directory, cli)))).join(delimiter);
}

async function openTrackedClient(dir: string, runEnv?: Record<string, string>) {
  const studio = await startedStudio({ dir, origins: [], runEnv });
  const client = await openClient(studio.url, { token: studio.token });
  const frames = trackFrames(client);

  await client.next();

  return { client, frames };
}

function trackFrames(client: Client): string[] {
  const seen: string[] = [];

  client.socket.on("message", (raw) => {
    seen.push(raw.toString());
  });

  return seen;
}

function ask(client: Client, request: Record<string, unknown>) {
  client.send(request);

  return client.next();
}

function baseExperiment(repo: string, runsOn: unknown) {
  return { id: "alpha", line: "flow", station: "work", runs_on: runsOn, subject: { repo, checks: [] }, tasks: [{ id: "t-1", start_sha: "abc1234", needs: { ticket: { value: "hi" } } }], arms: [{ model: "claude-b" }], replicates: 1, parallel: 1, budget_usd: BUDGET_USD, judge: { model: "claude-opus-5-5" } };
}

function collectionWithAgentModel(model: string, fallback?: string): string {
  const settings = fallback === undefined ? [`model: ${model}`, ""] : [`model: ${model}`, `model_fallback: ${fallback}`, ""];
  const dir = collectionOnDisk([
    { path: "flow/assembly-line.yaml", text: lineYaml("flow", "worker") },
    { path: "flow/agents/worker.md", text: agentMarkdown("Work {ticket}.", settings.join(NEWLINE)) },
  ]);

  scratches.push(dir);

  return dir;
}
