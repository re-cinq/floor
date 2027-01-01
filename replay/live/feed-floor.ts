// The floor a feed replay dials: the real server and live socket over memory stores, its read of a run held until a step lets it go, and each read of the journal held until a step lets it go, one entry at a time.
import type { Server } from "@hapi/hapi";
import { createMemoryStores, type JournalEntry, type RunNotifier } from "@floor/store";
import { memoryDeps, type Deps } from "../../apps/api/src/deps.js";
import { loadGatewayKeys } from "../../apps/api/src/gateway-keys.js";
import { buildServer } from "../../apps/api/src/server.js";
import { SERVICE_STATION, WORK_LINE } from "../../apps/api/src/test-fixtures.js";
import { SERVICE_TOKEN } from "../../apps/api/src/test-server.js";
import { queueFacts } from "../ending/queue-facts.js";
import type { Listening, ListeningBackend } from "./feed-listening.js";

const VIEWERS_PER_RUN = 1;
const EVERY_ENTRY = 100;

export interface FeedFloor {
  server: Server;
  runId: string;
  listening: Listening;
  /** Resolves at the next read of a run, with what lets that read go on. */
  nextRead: () => Promise<() => void>;
  /** Resolves at the next read of the journal, with what lets that read go on. */
  nextReplay: () => Promise<() => void>;
  journal: () => Promise<JournalEntry[]>;
  queued: () => ReturnType<typeof queueFacts>;
  listenFailed: () => boolean;
  /** Whether a try at listening of this replica has succeeded. */
  listens: () => boolean;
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
  const journal = journalOf(deps, runId);
  const queued = () => queueFacts({ runs: () => deps.runs, events: () => deps.events }, runId);
  const gates = { nextRead: heldReads(deps), nextReplay: heldReplays(deps), ...watchedListening(listening.notifier) };

  await server.start();

  return { server, runId, listening, runState, journal, queued, ...gates, close: () => closed(server, listening) };
}

async function cancelledRun(deps: Deps): Promise<string> {
  await deps.definitions.put("station", "work", SERVICE_STATION);
  await deps.definitions.put("line", "sample", WORK_LINE);
  const { run } = await deps.runs.start({ lineId: "sample", repo: "r", startItems: {} });

  await deps.runs.cancel(run.id, "by hand");

  return run.id;
}

/** Reads the whole journal past the hold, which is put on it later. */
function journalOf({ journal }: Deps, runId: string): FeedFloor["journal"] {
  const since = journal.since.bind(journal);

  return async () => (await since(runId, 0, EVERY_ENTRY))!.items;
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
  const since = journal.since.bind(journal);
  let onReplay: (release: () => void) => void = () => undefined;

  journal.since = async (runId, after) => {
    await new Promise<void>((release) => onReplay(release));

    return since(runId, after, 1);
  };

  return () => new Promise((resolve) => (onReplay = resolve));
}

function watchedListening(notifier: RunNotifier): Pick<FeedFloor, "listenFailed" | "listens"> {
  const subscribe = notifier.subscribe.bind(notifier);
  let failed = false;
  let listens = false;

  notifier.subscribe = (id, listener) =>
    subscribe(id, listener).then(
      (stop) => {
        listens = true;

        return stop;
      },
      (error: unknown) => {
        failed = true;
        throw error;
      },
    );

  return { listenFailed: () => failed, listens: () => listens };
}

async function closed(server: Server, listening: Listening): Promise<void> {
  await server.stop();
  await listening.close();
}
