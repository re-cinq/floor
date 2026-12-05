import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { REVIEW_LINE, REVIEW_STATION } from "./assembly-run-store.fixtures.js";
import { createMemoryStores, type MemoryStores } from "./memory-stores.js";
import { loadSnapshot } from "./memory-snapshot.js";
import { persistMemoryStores } from "./memory-snapshot-autosave.js";

const NOW = new Date("2026-12-05T08:00:00.000Z");
const DELAY_MS = 20;
const QUIET_MS = 150;
const MAX_POLLS = 400;

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "memory-snapshot-autosave-"));
  file = path.join(folder, "floor-state.json");
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

function sleep(millis: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, millis));
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function waitFor(condition: () => Promise<boolean>): Promise<void> {
  for (let poll = 0; poll < MAX_POLLS; poll += 1) {
    if (await condition()) return;

    await sleep(5);
  }

  throw new Error("Timed out waiting for the snapshot");
}

function persisted(options: { delayMs?: number; onSaved?: () => void; onError?: (error: unknown) => void } = {}) {
  const plain = createMemoryStores({ now: () => NOW });

  return persistMemoryStores(plain, { file, delayMs: DELAY_MS, ...options });
}

function putLine(stores: MemoryStores) {
  return stores.definitions().put("line", "code-review", REVIEW_LINE);
}

function putStation(stores: MemoryStores) {
  return stores.definitions().put("station", "review", REVIEW_STATION);
}

function reportUnknownVisit(stores: MemoryStores) {
  return stores.runs().report("unknown-visit", { outcome: "success" });
}

async function restoredStores(): Promise<MemoryStores> {
  const { state } = await loadSnapshot(file);

  return createMemoryStores({ now: () => NOW, state });
}

describe("persistMemoryStores", () => {
  it("writes no file when no store call was made", async () => {
    const autosave = persisted();

    await sleep(QUIET_MS);
    await autosave.close();

    expect(await exists(file)).toEqual(false);
  });

  it("writes no file when a store call only reads", async () => {
    const autosave = persisted();
    const { stores } = autosave;

    await stores.definitions().latest("line", "code-review");
    await sleep(QUIET_MS);
    await autosave.close();

    expect(await exists(file)).toEqual(false);
  });

  it("writes nothing for a store call made after close", async () => {
    const autosave = persisted();
    await autosave.close();

    await putLine(autosave.stores);
    await sleep(QUIET_MS);

    expect(await exists(file)).toEqual(false);
  });

  it("saves once when two changes come within the delay", async () => {
    let saves = 0;
    const autosave = persisted({ onSaved: () => (saves += 1) });

    await putLine(autosave.stores);
    await putStation(autosave.stores);
    await waitFor(() => exists(file));
    await sleep(QUIET_MS);
    await autosave.close();

    expect(saves).toEqual(1);
  });

  it("writes nothing more when a later change leaves the state as last saved", async () => {
    let saves = 0;
    const autosave = persisted({ onSaved: () => (saves += 1) });

    await putLine(autosave.stores);
    await waitFor(() => exists(file));
    await sleep(QUIET_MS);
    await putLine(autosave.stores);
    await sleep(QUIET_MS);
    await autosave.close();

    expect(saves).toEqual(1);
  });

  it("saves a put definition once the delay has passed", async () => {
    const autosave = persisted();

    await putLine(autosave.stores);
    await waitFor(() => exists(file));
    await autosave.close();

    const restored = await restoredStores();
    expect((await restored.definitions().latest("line", "code-review"))?.body).toEqual(REVIEW_LINE);
  });

  it("saves on flush without waiting for the delay", async () => {
    const autosave = persisted({ delayMs: 60_000 });

    await putLine(autosave.stores);
    await autosave.flush();

    const restored = await restoredStores();
    expect((await restored.definitions().latest("line", "code-review"))?.body).toEqual(REVIEW_LINE);
    await autosave.close();
  });

  it("writes once when two flushes overlap", async () => {
    let saves = 0;
    const errors: unknown[] = [];
    const autosave = persisted({ delayMs: 60_000, onSaved: () => (saves += 1), onError: (error) => errors.push(error) });

    await putLine(autosave.stores);
    await Promise.all([autosave.flush(), autosave.flush()]);
    await autosave.close();

    expect({ saves, errors }).toEqual({ saves: 1, errors: [] });
  });

  it("reports a failed serialise to onError and saves the next change, with a BigInt put into the raw state", async () => {
    const errors: unknown[] = [];
    const plain = createMemoryStores({ now: () => NOW });
    const autosave = persistMemoryStores(plain, { file, delayMs: DELAY_MS, onError: (error) => errors.push(error) });
    await putLine(autosave.stores);
    await waitFor(() => exists(file));
    await sleep(QUIET_MS);
    const { histories } = plain.state.definitions;
    const [row] = [...histories.values()].flat();
    Object.assign(row, { unserialisable: 1n });

    await putStation(autosave.stores);
    await waitFor(async () => errors.length > 0);
    Reflect.deleteProperty(row, "unserialisable");
    await putLine(autosave.stores);
    await sleep(QUIET_MS);
    await autosave.close();

    const restored = await restoredStores();
    expect({
      errors: errors.length,
      station: (await restored.definitions().latest("station", "review"))?.body,
    }).toEqual({ errors: 1, station: REVIEW_STATION });
  });

  it("saves the state when a store call rejects, the caller still seeing the rejection", async () => {
    const plain = createMemoryStores({ now: () => NOW });
    const autosave = persistMemoryStores(plain, { file, delayMs: DELAY_MS });
    const { trails } = plain.state.records;
    trails.set("log:changed-visit", []);

    const outcome = await reportUnknownVisit(autosave.stores).then(
      () => "fulfilled",
      (error: Error) => error.message,
    );
    await waitFor(() => exists(file));
    await autosave.close();

    const { state } = await loadSnapshot(file);
    const { trails: savedTrails } = state.records;
    expect({ outcome, trails: [...savedTrails.keys()] }).toEqual({ outcome: 'no visit "unknown-visit"', trails: ["log:changed-visit"] });
  });

  it("reports a failed save to onError and saves the next change", async () => {
    const errors: unknown[] = [];
    const autosave = persisted({ onError: (error) => errors.push(error) });
    const obstacle = `${file}.tmp-${process.pid}`;
    await mkdir(obstacle);

    await putLine(autosave.stores);
    await waitFor(async () => errors.length > 0);
    await rm(obstacle, { recursive: true });
    await putStation(autosave.stores);
    await waitFor(() => exists(file));
    await autosave.close();

    const restored = await restoredStores();
    expect({
      failed: errors.length > 0,
      station: (await restored.definitions().latest("station", "review"))?.body,
      files: await readdir(folder),
    }).toEqual({ failed: true, station: REVIEW_STATION, files: ["floor-state.json"] });
  });
});
