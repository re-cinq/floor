// The floor a feed replay dials: the real server and live socket over memory stores, its read of a run held until a step lets it go, and its replay of the journal held for good.
import type { Server } from "@hapi/hapi";
import { createMemoryStores, type RunNotifier } from "@floor/store";
import { memoryDeps, type Deps } from "../../apps/api/src/deps.js";
import { loadGatewayKeys } from "../../apps/api/src/gateway-keys.js";
import { buildServer } from "../../apps/api/src/server.js";
import { SERVICE_STATION, WORK_LINE } from "../../apps/api/src/test-fixtures.js";
import { SERVICE_TOKEN } from "../../apps/api/src/test-server.js";
import type { Listening, ListeningBackend } from "./feed-listening.js";

const VIEWERS_PER_RUN = 1;

export interface FeedFloor {
  server: Server;
  runId: string;
  listening: Listening;
  /** Resolves at the next read of a run, with what lets that read go on. */
  nextRead: () => Promise<() => void>;
  /** Resolves at the next replay of a journal. */
  nextReplay: () => Promise<void>;
  listenFailed: () => boolean;
  runState: () => Promise<string | null | undefined>;
  close: () => Promise<void>;
}

const CONFIG = {
  port: 0,
  databaseUrl: "memory",
  serviceToken: SERVICE_TOKEN,
  visitTokenSecret: "replay-visit-secret",
  baseUrl: "http://localhost:0",
  leaseKey: 0x7265706cn,
  pollMs: 10,
  sweepMs: 0,
  reapMs: 0,
  gatewayKeys: loadGatewayKeys({}),
  live: { viewersPerRun: VIEWERS_PER_RUN },
};

export async function openFeedFloor(backend: ListeningBackend): Promise<FeedFloor> {
  const stores = createMemoryStores();
  const listening = await backend.open(stores.notifier);
  const deps: Deps = { ...memoryDeps(stores, CONFIG), notifier: listening.notifier };
  const runId = await cancelledRun(deps);
  const server = await buildServer(deps, () => true);
  const runState = async () => (await stores.runs().get(runId))?.outcome;
  const gates = { nextRead: heldReads(deps), nextReplay: heldReplays(deps), listenFailed: watchedListening(listening.notifier) };

  await server.start();

  return { server, runId, listening, runState, ...gates, close: () => closed(server, listening) };
}

async function cancelledRun(deps: Deps): Promise<string> {
  await deps.definitions.put("station", "work", SERVICE_STATION);
  await deps.definitions.put("line", "sample", WORK_LINE);
  const { run } = await deps.runs.start({ lineId: "sample", repo: "r", startItems: {} });

  await deps.runs.cancel(run.id, "by hand");

  return run.id;
}

function heldReads({ runs }: Deps): FeedFloor["nextRead"] {
  const read = runs.get.bind(runs);
  let onRead: (release: () => void) => void = () => undefined;

  runs.get = async (id) => {
    await new Promise<void>((release) => onRead(release));

    return read(id);
  };

  return () => new Promise((resolve) => (onRead = resolve));
}

function heldReplays({ journal }: Deps): FeedFloor["nextReplay"] {
  let onReplay: () => void = () => undefined;

  journal.since = () => {
    onReplay();

    return new Promise<never>(() => undefined);
  };

  return () => new Promise((resolve) => (onReplay = resolve));
}

function watchedListening(notifier: RunNotifier): FeedFloor["listenFailed"] {
  const subscribe = notifier.subscribe.bind(notifier);
  let failed = false;

  notifier.subscribe = (id, listener) =>
    subscribe(id, listener).catch((error: unknown) => {
      failed = true;
      throw error;
    });

  return () => failed;
}

async function closed(server: Server, listening: Listening): Promise<void> {
  await server.stop();
  await listening.close();
}
