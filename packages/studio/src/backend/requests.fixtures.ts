import { LOCAL_CLI_LAUNCHER_NAME } from "@floor/agent-runner";
import { collectionView }from "./collection-view.js";
import { WORKER_COLLECTION } from "./collection-view.fixtures.js";

export const WORKER_VIEW = collectionView(WORKER_COLLECTION, { hostKeys: [], groups: [] });

/** A StudioContext over the worker collection with no runs, whose every write does nothing. */
export const IDLE_CONTEXT = { readCollection: async () => WORKER_VIEW, writeAgent: async () => undefined, writeExtra: async () => undefined, readFixture: async () => ({}), writeFixture: async () => undefined, readRun: async () => undefined, writeRun: async () => undefined, hostKeys: [], launcherNameFor: () => LOCAL_CLI_LAUNCHER_NAME, picks: new Map(), floorRuns: new Map(), warn: () => undefined, runs: new Map(), collectionDir: "", broadcast: () => undefined, openFolder: () => undefined };
