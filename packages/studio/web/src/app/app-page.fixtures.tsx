import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { WORKER_COLLECTION } from "../../../src/backend/collection-view.fixtures";
import { isExecutable } from "../../../src/backend/host-cli";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { startStudio, type Studio } from "../../../src/backend/start-studio";
import { startTestFloor } from "../../../src/backend/test-floor-server";
import { createBlobStore } from "../../../src/test-floor/blob-store";
import { createVisitTokens } from "../../../src/test-floor/visit-tokens";
import App from "./App";

export const running: Studio[] = [];
const TOKEN_BYTES = 16;
const floorClosers: (() => Promise<void>)[] = [];

export async function closeStudios(): Promise<void> {
  await Promise.all([...running.splice(0).map((studio) => studio.close()), ...floorClosers.splice(0).map((close) => close())]);
  window.location.hash = "";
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
  floor?: { url: string; token: string };
  /** Serves the studio's own test floor on a free port, so a worker's post reaches a floor that answers. */
  realFloor?: boolean;
}

export async function openPage(files: CollectionFile[], options: PageOptions = {}): Promise<OpenedPage> {
  const dir = options.dir ?? collectionOnDisk(files);
  const studio = await startStudio({ dir, port: 0, hostKeys: [], origins: [], runEnv: options.runEnv ?? { PATH: pathWithoutGh() }, openFolder: options.openFolder, watchDebounceMs: options.watchDebounceMs });

  running.push(studio);
  if (options.floor) await studio.serveFloor({ ...options.floor, onWarning: () => undefined });
  if (options.realFloor) await serveRealFloor(studio);
  window.location.hash = hashOf(studio, options);
  render(<App />);

  return { dir, studio };
}

/** This process's PATH minus the folders holding a gh, so a page never shows the host's GitHub login. */
function pathWithoutGh(): string {
  return (process.env.PATH ?? "").split(delimiter).filter((directory) => !isExecutable(join(directory, "gh"))).join(delimiter);
}

async function serveRealFloor(studio: Studio): Promise<void> {
  const token = "tok-real";
  const blobsDir = mkdtempSync(join(tmpdir(), "floor-page-blobs-"));
  const floor = await startTestFloor({ port: 0, token, queue: studio.testFloor, visits: studio.floorVisits, tokens: createVisitTokens(() => randomBytes(TOKEN_BYTES).toString("hex")), blobs: createBlobStore(blobsDir), dispatchChanged: studio.dispatchChanged, reportFromWorker: studio.reportFromWorker, startFromVisit: studio.startFromVisit });

  await studio.serveFloor({ url: floor.url, token, onWarning: () => undefined });
  floorClosers.push(async () => {
    await floor.close();
    rmSync(blobsDir, { recursive: true, force: true });
  });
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
