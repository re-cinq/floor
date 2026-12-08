// What the studio keeps of the floor runs it follows, so a restart follows them again: studio-run.json in each run folder, and an index of the run folders in the collection's studio folder.
import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Permission } from "../protocol.js";
import type { ReplaySource, TestRunState } from "../test-run/test-run-state.js";
import { parseJsonText } from "./parse-json-text.js";
import { storeFolderIn } from "./store-folder.js";

const RUN_FILE = "studio-run.json";
const INDEX_FILE = "runs.json";

export interface RememberedRun {
  runId: string;
  lineId: string;
  permission: Permission;
  gitAndGh: boolean;
  checkouts: Record<string, string>;
  /** The run a replay was started from and the visits copied from it, which the floor's run does not hold. */
  replaying?: { replayOf: ReplaySource; copied: TestRunState["visits"] };
}

export async function rememberRun(collectionDir: string, folder: string, run: RememberedRun): Promise<void> {
  const indexFile = join(await storeFolderIn(collectionDir), INDEX_FILE);

  await writtenAtomically(join(folder, RUN_FILE), run);
  await inTurn(indexFile, async () => {
    const index = await readJson<Record<string, string>>(indexFile);

    await writtenAtomically(indexFile, { ...index, [run.runId]: folder });
  });
}

/** Each remembered run id with its folder; the run is null when its file cannot be read. */
export async function rememberedRuns(collectionDir: string): Promise<{ runId: string; folder: string; run: RememberedRun | null }[]> {
  const index = await readJson<Record<string, string>>(join(await storeFolderIn(collectionDir), INDEX_FILE));

  return Promise.all(Object.entries(index ?? {}).map(async ([runId, folder]) => ({ runId, folder, run: await readJson<RememberedRun>(join(folder, RUN_FILE)) })));
}

const lastUpdateOf = new Map<string, Promise<unknown>>();

function inTurn(file: string, update: () => Promise<void>): Promise<void> {
  const turn = (lastUpdateOf.get(file) ?? Promise.resolve()).catch(() => undefined).then(update);

  lastUpdateOf.set(file, turn);

  return turn;
}

async function readJson<Shape>(file: string): Promise<Shape | null> {
  return parseJsonText<Shape>(await readFile(file, "utf8").catch(() => ""));
}

async function writtenAtomically(file: string, value: unknown): Promise<void> {
  const pending = `${file}.${randomUUID()}.tmp`;

  await writeFile(pending, JSON.stringify(value));
  await rename(pending, file);
}
