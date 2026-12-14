// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WebSocket, WebSocketServer } from "ws";
import type { ClusterVersions, WorkerClaimView } from "@re-cinq/floor-contracts";
import { agentMarkdown } from "../../../src/backend/collection-view.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage, reloadPage } from "./app-page.fixtures";
import { cleanScratchRepos, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const NEWLINE = String.fromCharCode(10);
const NOW = new Date("2026-12-13T10:00:00.000Z");
const CLAIMED_2S_AGO = "2026-12-13T09:59:58.000Z";
const CLAIMED_60S_AGO = "2026-12-13T09:59:00.000Z";
const EAST_SEEN = "2026-12-13T10:00:00.000Z";
const WEST_SEEN = "2026-12-13T09:59:00.000Z";
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const SCHEMA_VERSION = 12;
const PROD_TOKEN = "page-secret-prod-token";
const DOWN_TOKEN = "page-secret-down-token";

const scratches: string[] = [];
const cleanups: (() => Promise<void>)[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(async () => {
  vi.useRealTimers();
  await closeStudios();
  await Promise.all(cleanups.splice(0).map((stop) => stop()));
  cleanScratchRepos();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("App experiment Runs on", () => {
  it("lists clusters with live/stale states and floor problems, updates models while keeping ticks, saves runs_on across reloads, enables Plan runs, shows not found when unlisted, and sends no floor tokens to the page", async () => {
    const { floorsFile, dir, experimentFile, tap } = await openRunsOnExperiment();
    const initial = await pickClusterAndInspectModels(experimentFile);
    const planState = await inspectPlanTabDisabledRuns();
    const reload = await inspectReloadAndUnlisted(floorsFile);
    const tokenLeaked = tap.frames.some((raw) => raw.includes(PROD_TOKEN) || raw.includes(DOWN_TOKEN));

    scratches.push(dir);
    expect({ ...initial, planState, ...reload, tokenLeaked }).toEqual({
      initialSelected: "This machine",
      eastDisabled: false,
      westDisabled: true,
      problemVisible: true,
      clusterModelDisabled: false,
      keptSonnetTick: true,
      savedRunsOn: { floor: "prod", cluster: "east" },
      planState: { startDisabled: false, cellRunDisabled: false },
      selectedAfterReload: "prod / east",
      selectedWhenUnlisted: "prod / east · not found",
      tokenLeaked: false,
    });
  });
});

async function openRunsOnExperiment() {
  const prodUrl = await startFloorServer(
    [
      { id: "east", build: "b1", subsystem: null, models: { refreshedAt: EAST_SEEN, vendors: [{ vendor: "claude", provider: "anthropic", secretRefs: [], error: "", models: [{ id: "claude-a", displayName: "Claude A" }] }] }, lastSeenAt: EAST_SEEN },
      { id: "west", build: "b1", subsystem: null, models: null, lastSeenAt: WEST_SEEN },
    ],
    [
      { tag: "cluster:east", claimedBy: "worker-east", lastClaimAt: CLAIMED_2S_AGO },
      { tag: "cluster:west", claimedBy: "worker-west", lastClaimAt: CLAIMED_60S_AGO },
    ],
  );
  const collection = collectionWithSonnetAgent();
  const dir = collectionOnDisk(collection);
  const experimentFile = writeExperimentFile(dir, { id: "alpha", repoPath: "https://example.com/sample-repo.git", commitSha: "abc1234", arms: [{ model: "claude-sonnet-5-5" }] });
  const floorsFile = setupFloorsConfig([{ name: "down", url: await closedFloorUrl(), token_env: "PAGE_DOWN_TOKEN" }, { name: "prod", url: prodUrl, token_env: "PAGE_PROD_TOKEN" }]);
  const tap = await startFrameTap();

  await openPage(collection, { dir, runEnv: claudeOnPathEnv(), floor: null, socketOf: tap.through });
  await userEvent.click(await screen.findByText("alpha"));

  return { floorsFile, dir, experimentFile, tap };
}

async function pickClusterAndInspectModels(experimentFile: string) {
  const runsOn = (await screen.findByRole("combobox", { name: /runs on/i })) as HTMLSelectElement;
  const eastOption = (await within(runsOn).findByRole("option", { name: "prod / east" })) as HTMLOptionElement;
  const westOption = within(runsOn).getByRole("option", { name: /^prod \/ west · last seen / }) as HTMLOptionElement;
  const initialSelected = selectedOptionText(runsOn);
  const problemVisible = Boolean(await screen.findByText(/down cannot be reached/));

  return { initialSelected, eastDisabled: eastOption.disabled, westDisabled: westOption.disabled, problemVisible, ...(await selectEastAndSave(runsOn, eastOption, experimentFile)) };
}

async function selectEastAndSave(runsOn: HTMLSelectElement, eastOption: HTMLOptionElement, experimentFile: string) {
  await userEvent.selectOptions(runsOn, eastOption);
  const modelsGroup = await screen.findByRole("group", { name: /models/i });
  const clusterModelBox = (await within(modelsGroup).findByRole("checkbox", { name: /^claude-a(\s|$)/ })) as HTMLInputElement;
  const keptSonnetTick = (within(modelsGroup).getByRole("checkbox", { name: /^claude-sonnet-5-5(\s|$)/ }) as HTMLInputElement).checked;

  await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
  await waitUntilSaved();

  return { clusterModelDisabled: clusterModelBox.disabled, keptSonnetTick, savedRunsOn: (JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>)["runs_on"] };
}

async function inspectPlanTabDisabledRuns() {
  await userEvent.click(screen.getByRole("tab", { name: /^plan$/i }));
  const planPanel = await screen.findByRole("tabpanel", { name: /^plan$/i });
  const startButton = (await within(planPanel).findByRole("button", { name: /^start$/i })) as HTMLButtonElement;
  const cellRunButton = within(planPanel).getByRole("button", { name: /^run$/i }) as HTMLButtonElement;

  return { startDisabled: startButton.disabled, cellRunDisabled: cellRunButton.disabled };
}

async function inspectReloadAndUnlisted(floorsFile: string) {
  reloadPage();
  await userEvent.click(await screen.findByText("alpha"));
  const reloadedRunsOn = (await screen.findByRole("combobox", { name: /runs on/i })) as HTMLSelectElement;

  await within(reloadedRunsOn).findByRole("option", { name: "prod / east" });
  const selectedAfterReload = selectedOptionText(reloadedRunsOn);

  writeFileSync(floorsFile, "[]");
  reloadPage();
  await userEvent.click(await screen.findByText("alpha"));
  const unlistedRunsOn = (await screen.findByRole("combobox", { name: /runs on/i })) as HTMLSelectElement;
  const selectedWhenUnlisted = await waitFor(() => {
    const label = selectedOptionText(unlistedRunsOn);

    if (label !== "prod / east · not found") throw new Error(`got ${label}`);

    return label;
  });

  return { selectedAfterReload, selectedWhenUnlisted };
}

async function startFloorServer(clusters: ClusterVersions[], workers: WorkerClaimView[]): Promise<string> {
  const server = createServer((request: IncomingMessage, response: ServerResponse) => serveFloor(clusters, workers, request, response));

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  cleanups.push(() => new Promise((resolve) => server.close(() => resolve())));

  return `http://127.0.0.1:${port}`;
}

function serveFloor(clusters: ClusterVersions[], workers: WorkerClaimView[], request: IncomingMessage, response: ServerResponse): void {
  const body = request.url === "/version" ? { sha: "dev", schemaVersion: SCHEMA_VERSION, runsLoop: true, clusters } : request.url === "/workers" ? workers : undefined;

  if (body === undefined) {
    response.writeHead(HTTP_NOT_FOUND);
    response.end();

    return;
  }

  response.writeHead(HTTP_OK, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function closedFloorUrl(): Promise<string> {
  const server = createServer();

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  await new Promise<void>((resolve) => server.close(() => resolve()));

  return `http://127.0.0.1:${port}`;
}

async function startFrameTap(): Promise<{ through: (studio: { url: string }) => string; frames: string[] }> {
  const frames: string[] = [];
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  let targetUrl = "";

  await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
  wss.on("connection", (browser, req) => forwardSocket(browser, new WebSocket(new URL(req.url ?? "/", targetUrl)), frames));
  const { port } = wss.address() as AddressInfo;

  cleanups.push(() => new Promise((resolve) => {
    wss.clients.forEach((client) => client.terminate());
    wss.close(() => resolve());
  }));

  return {
    through: (studio) => {
      targetUrl = studio.url;

      return `ws://127.0.0.1:${port}`;
    },
    frames,
  };
}

function forwardSocket(browser: WebSocket, upstream: WebSocket, frames: string[]): void {
  const pending: { payload: WebSocket.RawData; binary: boolean }[] = [];

  browser.on("message", (payload, binary) => (upstream.readyState === WebSocket.OPEN ? upstream.send(payload, { binary }) : pending.push({ payload, binary })));
  upstream.on("open", () => pending.splice(0).forEach(({ payload, binary }) => upstream.send(payload, { binary })));
  upstream.on("message", (payload, binary) => {
    frames.push(payload.toString());
    browser.send(payload, { binary });
  });
  browser.on("close", () => upstream.close());
  upstream.on("close", () => browser.close());
}

function claudeOnPathEnv(): Record<string, string> {
  const scratch = mkdtempSync(join(tmpdir(), "studio-runs-on-ui-cli-"));

  scratches.push(scratch);
  writeFileSync(join(scratch, "claude"), ["#!/bin/sh", "exit 0", ""].join(NEWLINE), { mode: 0o755 });

  return { PATH: `${scratch}${delimiter}${process.env.PATH ?? ""}` };
}

function collectionWithSonnetAgent() {
  const text = agentMarkdown("Draft {ticket}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE));

  return EXPERIMENTS_COLLECTION.map((file) => (file.path === "review-loop/agents/draft-writer.md" ? { ...file, text } : file));
}

function setupFloorsConfig(floors: Record<string, string>[]): string {
  const configHome = mkdtempSync(join(tmpdir(), "studio-runs-on-ui-cfg-"));
  const folder = join(configHome, "floor-studio");

  scratches.push(configHome);
  vi.stubEnv("XDG_CONFIG_HOME", configHome);
  vi.stubEnv("PAGE_PROD_TOKEN", PROD_TOKEN);
  vi.stubEnv("PAGE_DOWN_TOKEN", DOWN_TOKEN);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "floors.json"), JSON.stringify(floors, null, 2));

  return join(folder, "floors.json");
}

function selectedOptionText(select: HTMLSelectElement): string | undefined {
  const chosen = select.selectedOptions.item(0);

  return chosen ? chosen.textContent : undefined;
}

async function waitUntilSaved(): Promise<void> {
  await waitFor(() => {
    const save = screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement;

    if (!save.disabled) throw new Error("save button is still enabled");
  });
}
