import { createDispatchQueue } from "../test-floor/dispatch-queue.js";
import { collectionView } from "./collection-view.js";
import { WORKER_COLLECTION } from "./collection-view.fixtures.js";

export const WORKER_VIEW = collectionView(WORKER_COLLECTION, []);

/** A StudioContext over the worker collection with no runs and no test runs, whose every write does nothing. */
export const IDLE_CONTEXT = { readCollection: async () => WORKER_VIEW, writeAgent: async () => undefined, writeExtra: async () => undefined, readFixture: async () => ({}), writeFixture: async () => undefined, readRun: async () => undefined, writeRun: async () => undefined, hostKeys: [], picks: new Map(), floorRuns: new Map(), warn: () => undefined, runs: new Map(), collectionDir: "", testRuns: new Map(), testFloor: createDispatchQueue(() => new Date()), broadcast: () => undefined, openFolder: () => undefined };
