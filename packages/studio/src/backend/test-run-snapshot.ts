// The collection's definitions a local test run snapshotted; past runs keep their copy under SNAPSHOT_FOLDER.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { COLLECTION_SETTINGS_FILE, collectionFilesIn } from "@re-cinq/floor-pipeline";

export const SNAPSHOT_FOLDER = "definitions";

interface SnapshotFile {
  path: string;
  text: string;
}

export async function snapshotPathsIn(collectionDir: string): Promise<string[]> {
  return (await snapshotFilesIn(collectionDir)).map(({ path }) => path);
}

async function snapshotFilesIn(collectionDir: string): Promise<SnapshotFile[]> {
  const files = [...(await collectionFilesIn(collectionDir)), ...(await settingsFileIn(collectionDir))];

  return files.sort((first, second) => (first.path < second.path ? -1 : first.path > second.path ? 1 : 0));
}

function settingsFileIn(collectionDir: string): Promise<SnapshotFile[]> {
  return readFile(join(collectionDir, COLLECTION_SETTINGS_FILE), "utf8").then((text) => [{ path: COLLECTION_SETTINGS_FILE, text }], () => []);
}
