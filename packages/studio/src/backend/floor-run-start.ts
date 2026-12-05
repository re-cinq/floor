// Starts a run of a collection's line on a real floor, refusing in Studio's own words before anything reaches it.
import { readFile } from "node:fs/promises";
import { applyCollection, collectionSettingsIn, readCollectionDirectory } from "@re-cinq/floor-pipeline";
import { createFloorClient, serviceToken, type FloorClient } from "@re-cinq/floor-client";
import type { Item, RunView } from "@re-cinq/floor-contracts";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { enforceStartable } from "../test-run/start-blockers.js";
import { startItemsOf } from "../test-run/start-items.js";
import { AS_WRITTEN } from "./collection-view.js";
import { readTestLine } from "./read-test-line.js";
import { enforceNeedFilesOnDisk } from "./test-run-supplied-files.js";

export interface FloorRunStart {
  collectionDir: string;
  lineId: string;
  entered: Record<string, string>;
  hostKeys: readonly string[];
}

interface FloorAccess {
  url: string;
  token: string;
}

interface Refused {
  path: string;
  reason: string;
}

export async function startFloorRun(floor: FloorAccess, start: FloorRunStart): Promise<RunView> {
  const asked = await enforceStartableLocally(start);
  const collection = await readCollectionDirectory(start.collectionDir, { hostKeys: start.hostKeys, env: AS_WRITTEN });

  enforceLineNotRefused(await lineFoldersIn(start), collection.refused);
  await applyCollection(floor, collection);

  return startOnFloor(floor, start.lineId, asked);
}

async function enforceStartableLocally({ collectionDir, lineId, entered }: FloorRunStart): Promise<Record<string, Item>> {
  const line = await readTestLine(collectionDir, lineId);
  const { items: asked, missing } = startItemsOf(line, entered);

  enforceStartable(lineId, line, missing);
  enforceNeedFilesOnDisk(filePathsOf(asked));

  return asked;
}

function enforceLineNotRefused(lineFolders: readonly string[], refused: readonly Refused[]): void {
  const blocking = refused.filter(({ path }) => lineFolders.some((folder) => path.startsWith(folder)));

  enforce(blocking.length === 0, blocking.map(refusalText).join("\n"));
}

async function startOnFloor(floor: FloorAccess, lineId: string, asked: Record<string, Item>): Promise<RunView> {
  const client = createFloorClient({ url: floor.url, token: serviceToken(floor.token) });
  const startItems = await withFilesStored(client, asked);

  return (await client.lines.start(lineId, { startItems })).run;
}

async function lineFoldersIn({ collectionDir, lineId }: FloorRunStart): Promise<string[]> {
  const { groups } = await collectionSettingsIn(collectionDir);

  return [lineId, ...groups.map((group) => `${group}/${lineId}`)].map((folder) => `${folder}/`);
}

function refusalText({ path, reason }: Refused): string {
  return `${path}: ${reason}`;
}

function filePathsOf(asked: Record<string, Item>): Record<string, string> {
  const files = Object.entries(asked).filter(([, entry]) => entry.kind === "file");

  return Object.fromEntries(files.map(([name, entry]) => [name, entry.ref]));
}

async function withFilesStored(client: FloorClient, asked: Record<string, Item>): Promise<Record<string, Item>> {
  const stored = await Promise.all(Object.entries(asked).map(async ([name, entry]): Promise<[string, Item]> => [name, entry.kind === "file" ? await fileStored(client, entry) : entry]));

  return Object.fromEntries(stored);
}

async function fileStored(client: FloorClient, file: Item): Promise<Item> {
  const { hash } = await client.blobs.put(await readFile(file.ref));

  return { ...file, ref: hash };
}
