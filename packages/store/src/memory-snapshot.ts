import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isRecord, parseMemoryJson, stringifyMemoryJson } from "./memory-json.js";
import { createMemoryState, type MemoryState, type MemoryStores } from "./memory-stores.js";
import { stationKindsOfVisits } from "./memory-station-kinds.js";

const STATE_KEYS = Object.keys(createMemoryState());
const STUDIO_STOPPED = "Studio stopped";

export interface LoadedSnapshot {
  state: MemoryState;
  warning: string | null;
}

export async function saveSnapshot(file: string, state: MemoryState): Promise<void> {
  await writeSnapshotText(file, stringifyMemoryJson(state));
}

export async function writeSnapshotText(file: string, text: string): Promise<void> {
  const tempFile = `${file}.tmp-${process.pid}`;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(tempFile, text)
    .then(() => rename(tempFile, file))
    .catch(async (error) => {
      await rm(tempFile, { force: true }).catch(() => undefined);
      throw error;
    });
}

export async function loadSnapshot(file: string): Promise<LoadedSnapshot> {
  const text = await readText(file);
  if (text === null) return { state: createMemoryState(), warning: null };

  const parsed = parseSnapshot(text);
  if (!isMemoryState(parsed)) return { state: createMemoryState(), warning: `Ignoring ${file}: it is not a Floor state snapshot, starting empty` };

  return { state: parsed, warning: null };
}

export async function stopRunningAgents(stores: MemoryStores): Promise<string[]> {
  const { runs, visits } = stores.state.runs;
  const openRunIds = new Set(runs.filter(({ run }) => run.finishedAt === null).map(({ run }) => run.id));
  const unreported = visits.filter((visit) => visit.report === null && openRunIds.has(visit.runId));
  const stationKinds = await stationKindsOfVisits(stores.definitions(), unreported);
  const running = unreported.filter((visit) => visit.stationHash !== null && stationKinds.get(visit.stationHash) === "agent");

  await Promise.all(running.map((visit) => stores.runs().report(visit.id, { outcome: "failed", error: STUDIO_STOPPED })));

  return running.map((visit) => visit.id);
}

async function readText(file: string): Promise<string | null> {
  return readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
}

function parseSnapshot(text: string): unknown {
  try {
    return parseMemoryJson(text);
  } catch {
    return null;
  }
}

function isMemoryState(value: unknown): value is MemoryState {
  return isRecord(value) && STATE_KEYS.every((key) => isRecord(value[key]));
}
