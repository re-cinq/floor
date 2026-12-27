import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import type { ClaimedEvent } from "@re-cinq/floor-contracts";
import { createFloorClient, serviceToken as asServiceToken, type FloorClient } from "@re-cinq/floor-client";
import { WORKER_COLLECTION } from "../../../src/backend/collection-view.fixtures";
import { isExecutable } from "../../../src/backend/host-cli";
import { isolateConfigHome } from "../../../src/backend/config-home.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { startStudio, type Studio } from "../../../src/backend/start-studio";
import { startEmbeddedAgents } from "../../../src/backend/embedded-agents";
import { startEmbeddedFloor } from "../../../src/backend/embedded-floor";
import { vacantPort } from "../../../src/backend/embedded-floor.fixtures";
import { STORE_FOLDER } from "../../../src/backend/store-folder";
import App from "./App";

export const running: Studio[] = [];
const TOKEN_BYTES = 16;
const floorClosers = new Map<Studio, () => Promise<void>>();
const HOST_PATH = process.env.PATH;
const gitFolders: string[] = [];

export async function closeStudios(): Promise<void> {
  await Promise.all(running.splice(0).map(closeStudio));
  process.env.PATH = HOST_PATH;
  gitFolders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  vi.unstubAllEnvs();
  window.location.hash = "";
}

/** One studio closed with the embedded floor and agents beside it, as the studio command closes them; its state folder keeps the run for a studio opened on it again. */
export async function closeStudio(studio: Studio): Promise<void> {
  const closeFloor = floorClosers.get(studio);

  floorClosers.delete(studio);
  await Promise.all([studio.close(), closeFloor?.()]);
}

export interface OpenedPage {
  dir: string;
  studio: Studio;
}

interface PageOptions {
  dir?: string;
  token?: string;
  hash?: string;
  runEnv?: Record<string, string>;
  openFolder?: (path: string) => void;
  socketOf?: (studio: Studio) => string;
  watchDebounceMs?: number;
  /** The floor the studio serves instead of the embedded one; null serves none. */
  floor?: { url: string; token: string } | null;
}

export async function openPage(files: CollectionFile[], options: PageOptions = {}): Promise<OpenedPage> {
  const dir = options.dir ?? collectionOnDisk(files);
  const runEnv = options.runEnv ?? { PATH: pathWithoutGh() };

  isolateConfigHome();
  const studio = await startStudio({ dir, port: 0, hostKeys: [], origins: [], runEnv, openFolder: options.openFolder, watchDebounceMs: options.watchDebounceMs });

  running.push(studio);
  await serveFloorOf(studio, dir, options.floor, runEnv.PATH);
  window.location.hash = hashOf(studio, options);
  render(<App />);

  return { dir, studio };
}

/** This process's PATH minus the folders holding a gh, so a page never shows the host's GitHub login; the host's git stays, since gh and git often share a folder. */
function pathWithoutGh(): string {
  const directories = (process.env.PATH ?? "").split(delimiter);
  const gitFolder = mkdtempSync(join(tmpdir(), "studio-page-git-"));
  const hostGit = directories.map((directory) => join(directory, "git")).find(isExecutable);

  gitFolders.push(gitFolder);
  if (hostGit) symlinkSync(hostGit, join(gitFolder, "git"));

  return [gitFolder, ...directories.filter((directory) => !isExecutable(join(directory, "gh")))].join(delimiter);
}

async function serveFloorOf(studio: Studio, dir: string, given: PageOptions["floor"], agentPath: string | undefined): Promise<void> {
  if (given === null) return;
  if (given) return studio.serveFloor({ ...given, onWarning: () => undefined });

  return serveEmbeddedFloor(studio, dir, agentPath ?? pathWithoutGh());
}

/** The real embedded floor and its local agents, as the studio command starts them. */
async function serveEmbeddedFloor(studio: Studio, dir: string, agentPath: string): Promise<void> {
  process.env.PATH = agentPath;
  const stateFolder = join(dir, STORE_FOLDER);
  const serviceToken = "tok-embedded";
  const onWarning = (): void => undefined;
  const floor = await startEmbeddedFloor({ stateFolder, port: await vacantPort(), serviceToken, visitTokenSecret: randomBytes(TOKEN_BYTES).toString("hex"), onWarning });
  const agents = startEmbeddedAgents({ floorUrl: floor.url, serviceToken, root: join(stateFolder, "agents"), permission: "acceptEdits", gitAndGh: false, checkouts: {}, picksOfRun: studio.picksOfRun, onWarning, timings: { idleMs: AGENT_IDLE_MS, maxIdleMs: AGENT_IDLE_MS } });

  await studio.serveFloor({ url: floor.url, token: serviceToken, onWarning });
  floorsOf.set(studio, createFloorClient({ url: floor.url, token: asServiceToken(serviceToken) }));
  floorAddresses.set(studio, { url: floor.url, token: serviceToken });
  floorClosers.set(studio, async () => {
    await agents.stop();
    await floor.stop();
  });
}

const floorsOf = new WeakMap<Studio, FloorClient>();
const CLAIM_TIMEOUT_MS = 5000;
// The agents rest 5 s between two empty claims in production; a page test would sit that out before every visit.
const AGENT_IDLE_MS = 20;
const floorAddresses =new WeakMap<Studio, { url: string; token: string }>();

export async function claimOnFloor(studio: Studio, tag: string, workerId: string): Promise<ClaimedEvent[]> {
  const address = floorAddresses.get(studio);
  if (!address) throw new Error("this page serves no embedded floor");
  const response = await fetch(`${address.url}/events/claim`, {
    method: "POST",
    headers: { authorization: `Bearer ${address.token}`, "content-type": "application/json", "x-worker-id": workerId },
    body: JSON.stringify({ tags: [tag], limit: 10 }),
    signal: AbortSignal.timeout(CLAIM_TIMEOUT_MS),
  });

  return (await response.json()) as ClaimedEvent[];
}

/** The client of the embedded floor a page's studio serves, to read what the page's actions left on it. */
export function floorOf(studio: Studio): FloorClient {
  const floor = floorsOf.get(studio);
  if (!floor) throw new Error("this page serves no embedded floor");

  return floor;
}

function hashOf(studio: Studio, options: PageOptions): string {
  return `#${new URLSearchParams({ socket: options.socketOf?.(studio) ?? studio.url, token: options.token ?? studio.token }).toString()}${options.hash ?? ""}`;
}

export function reloadPage(): void {
  cleanup();
  render(<App />);
}

interface OpenedPromptEditor {
  dir: string;
  panel: HTMLElement;
  editor: HTMLElement;
}

export async function openPromptEditor(): Promise<OpenedPromptEditor> {
  const { dir } = await openPage(WORKER_COLLECTION, { hash: "&line=flow&node=work&tab=Prompt" });
  const panel = await screen.findByRole("tabpanel", { name: "Prompt" });

  await userEvent.click(await within(panel).findByRole("button", { name: "Edit prompt" }));

  return { dir, panel, editor: await within(panel).findByRole("textbox", { name: "Prompt" }) };
}
