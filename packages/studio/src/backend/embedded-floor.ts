import { mkdir } from "node:fs/promises";
import path from "node:path";
import { startMemoryFloor } from "@floor/api/embed";
import { createMemoryStores, loadSnapshot, persistMemoryStores, stopRunningAgents, type MemoryAutosave } from "@floor/store";

const SNAPSHOT_FILE = "floor-state.json";
const AUTOSAVE_DELAY_MS = 500;
const FLOOR_HOLDER = "studio";

export interface EmbeddedFloorOptions {
  stateFolder: string;
  port: number;
  serviceToken: string;
  visitTokenSecret: string;
  onWarning?: (message: string) => void;
}

export interface EmbeddedFloor {
  url: string;
  stop: () => Promise<void>;
}

export async function startEmbeddedFloor(options: EmbeddedFloorOptions): Promise<EmbeddedFloor> {
  const { port, serviceToken, visitTokenSecret } = options;
  const autosave = await loadAutosave(options);

  try {
    const floor = await startMemoryFloor(autosave.stores, { port, serviceToken, visitTokenSecret, holder: FLOOR_HOLDER });

    return { url: floor.uri, stop: () => stopTogether(floor.stop, autosave) };
  } catch (error) {
    await autosave.close();
    throw isPortInUse(error) ? new Error(`the floor port ${port} is already in use`) : error;
  }
}

async function loadAutosave({ stateFolder, onWarning }: EmbeddedFloorOptions): Promise<MemoryAutosave> {
  const file = path.join(stateFolder, SNAPSHOT_FILE);
  await mkdir(stateFolder, { recursive: true });
  const { state, warning } = await loadSnapshot(file);
  if (warning !== null) onWarning?.(warning);

  const plainStores = createMemoryStores({ state });
  const autosave = persistMemoryStores(plainStores, {
    file,
    delayMs: AUTOSAVE_DELAY_MS,
    onError: (error) => onWarning?.(`Could not save ${file}: ${String(error)}`),
  });
  // The plain stores bypass the autosave, so a rejection here leaves no timer and writes nothing.
  await stopRunningAgents(plainStores);
  await autosave.flush();

  return autosave;
}

async function stopTogether(stopFloor: () => Promise<void>, autosave: MemoryAutosave): Promise<void> {
  try {
    await stopFloor();
  } finally {
    await autosave.close();
  }
}

function isPortInUse(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "EADDRINUSE";
}
