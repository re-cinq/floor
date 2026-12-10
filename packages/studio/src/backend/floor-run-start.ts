// Starts a run of a collection's line on a real floor, refusing in Studio's own words before anything reaches it, and storing the files before the collection is applied, and applying only the started line and the agents its stations name.
import { readFile } from "node:fs/promises";
import { applyCollection, collectionSettingsIn, readCollectionDirectory, type CollectionOverlay } from "@re-cinq/floor-pipeline";
import type { FloorClient } from "@re-cinq/floor-client";
import type { Item, RunView } from "@re-cinq/floor-contracts";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { TestLine } from "../test-run/test-line.js";
import { enforceStartable } from "../test-run/start-blockers.js";
import { isBlobHash } from "../test-run/blob-hash.js";
import { startItemsOf } from "../test-run/start-items.js";
import { filledFrom } from "./collection-view.js";
import { homeExpanded } from "./expand-home.js";
import { enteredCheckoutsOf, firstRepoOf, foldersByUrl, gitItemsOf, type EnteredCheckout } from "./entered-checkouts.js";
import { floorClientOf } from "./floor-client.js";
import { readTestLine } from "./read-test-line.js";
import { enforceNeedFilesOnDisk } from "./test-run-supplied-files.js";

export interface FloorRunStart {
  collectionDir: string;
  lineId: string;
  entered: Record<string, string>;
  hostKeys: readonly string[];
  env?: Readonly<Record<string, string | undefined>>;
}

interface FloorAccess {
  url: string;
  token: string;
}

interface Refused {
  path: string;
  reason: string;
}

export interface FloorRunStarted {
  run: RunView;
  checkouts: Record<string, string>;
  joined: boolean;
  subject: string;
}

interface ReadyStart {
  line: TestLine;
  asked: Record<string, Item>;
  checkouts: EnteredCheckout[];
}

export async function startFloorRun(floor: FloorAccess, start: FloorRunStart): Promise<FloorRunStarted> {
  const { line, asked, checkouts } = await enforceStartableLocally(start);
  const overlay = await startableOverlayFor(start);
  const client = floorClientOf(floor);
  const startItems = await withFilesStored(client, asked);
  await applyCollection(floor, overlay);
  const repo = firstRepoOf(checkouts);
  const { run, joined } = await client.lines.start(start.lineId, { startItems, ...(repo === undefined ? {} : { repo }) });

  return { run, checkouts: foldersByUrl(checkouts), joined, subject: subjectOf(line, startItems) };
}

/** The collection as on disk now, narrowed to the line and its stations' agents, to apply before a run of the line starts; refuses when a file of the line's folders is refused. */
export async function startableOverlayFor(start: Pick<FloorRunStart, "collectionDir" | "lineId" | "hostKeys" | "env">): Promise<Pick<CollectionOverlay, "agents" | "pipelines">> {
  const collection = await readCollectionDirectory(start.collectionDir, { hostKeys: start.hostKeys, env: filledFrom(start.env ?? {}) });

  enforceLineNotRefused(await lineFoldersIn(start), collection.refused);

  return overlayNarrowedTo(start.lineId, collection);
}

function overlayNarrowedTo(lineId: string, overlay: CollectionOverlay): Pick<CollectionOverlay, "agents" | "pipelines"> {
  const pipelines = overlay.pipelines.filter((pipeline) => pipeline.line?.id === lineId);
  const agentIds = new Set(pipelines.flatMap((pipeline) => pipeline.stations.map(({ body }) => body.agentDefinition)));

  return { agents: new Map([...overlay.agents].filter(([name]) => agentIds.has(name))), pipelines };
}

async function enforceStartableLocally({ collectionDir, lineId, entered }: FloorRunStart): Promise<ReadyStart> {
  const line = await readTestLine(collectionDir, lineId);
  const { items: typedItems, missing } = startItemsOf(line, entered);
  const enteredItems = homeExpandedItems(typedItems);

  enforceStartable(lineId, line, missing);
  enforceNeedFilesOnDisk(filePathsOf(enteredItems));
  const checkouts = await enteredCheckoutsOf(enteredItems);

  return { line, asked: { ...enteredItems, ...gitItemsOf(checkouts) }, checkouts };
}

export function subjectOf({ body }: TestLine, startItems: Record<string, Item>): string {
  const { args } = body;
  const name = Object.keys(args).find((argName) => args[argName].subject);

  enforce(name !== undefined, "a line with no subject argument is refused by the collection reader before it starts");

  return `${name} ${startItems[name].ref}`;
}

export function enforceNotJoined(lineId: string, { run, joined }: { run: RunView; joined: boolean }, subject: string): void {
  enforce(!joined, `line ${lineId} already has an open run ${run.id} for ${subject}`);
}

function enforceLineNotRefused(lineFolders: readonly string[], refused: readonly Refused[]): void {
  const blocking = refused.filter(({ path }) => lineFolders.some((folder) => path.startsWith(folder)));

  enforce(blocking.length === 0, blocking.map(refusalText).join("\n"));
}

async function lineFoldersIn({ collectionDir, lineId }: Pick<FloorRunStart, "collectionDir" | "lineId">): Promise<string[]> {
  const { groups } = await collectionSettingsIn(collectionDir);

  return [lineId, ...groups.map((group) => `${group}/${lineId}`)].map((folder) => `${folder}/`);
}

function refusalText({ path, reason }: Refused): string {
  return `${path}: ${reason}`;
}

/** The items with each file's and checkout's `~` path made the home folder's, where the entered value comes in. */
function homeExpandedItems(asked: Record<string, Item>): Record<string, Item> {
  const expanded = Object.entries(asked).map(([name, entry]): [string, Item] => [name, entry.kind === "file" || entry.kind === "git" ? { ...entry, ref: homeExpanded(entry.ref) } : entry]);

  return Object.fromEntries(expanded);
}

function filePathsOf(asked: Record<string, Item>): Record<string, string> {
  const files = Object.entries(asked).filter(([, entry]) => entry.kind === "file");

  return Object.fromEntries(files.map(([name, entry]) => [name, entry.ref]));
}

export async function withFilesStored(client: FloorClient, asked: Record<string, Item>): Promise<Record<string, Item>> {
  const stored = await Promise.all(Object.entries(asked).map(async ([name, entry]): Promise<[string, Item]> => [name, entry.kind === "file" ? await fileStored(client, entry) : entry]));

  return Object.fromEntries(stored);
}

async function fileStored(client: FloorClient, file: Item): Promise<Item> {
  if (isBlobHash(file.ref)) return file;

  const { hash } = await client.blobs.put(await readFile(file.ref));

  return { ...file, ref: hash };
}
