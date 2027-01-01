// The floor these replays dial: the real server, live socket, loop and memory stores on a clock of the replay's own. The live socket's read of a run and of the journal are each held until a step lets them go, and a read of the journal gives one entry.
import type { Socket } from "node:net";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { Server } from "@hapi/hapi";
import { createMemoryStores, type JournalEntry, type MemoryStores } from "@floor/store";
import { vi } from "vitest";
import { memoryDeps, type Deps } from "../../apps/api/src/deps.js";
import { memoryConfig } from "../../apps/api/src/embed.js";
import { buildLoop } from "../../apps/api/src/engine/loop.js";
import { buildServer } from "../../apps/api/src/server.js";
import { SERVICE_TOKEN } from "../../apps/api/src/test-server.js";
import type { Harness } from "../ending/world.js";

const PING_MS = 1_234_567;
const EVERY_ENTRY = 100;
const DAY_MS = 86_400_000;

export const VISIT_SECRET = "replay-visit-secret";

const CONFIG = {
  ...memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: VISIT_SECRET, holder: "replay" }),
  live: { viewersPerRun: 1, bufferedBytes: 0, pingMs: PING_MS },
};

export interface HeldRead {
  release: () => void;
  fail: () => void;
}

const nothing = async () => undefined;

function harnessOf(stores: MemoryStores): Harness {
  const { runs, definitions, clusters, events } = stores;

  return { runs, definitions, clusters, events, name: "memory", open: nothing, reset: nothing, close: nothing, keepOnlyNeedTexts: nothing };
}

export class ReplayedLiveFloor {
  private served!: Server;
  /** The socket the floor holds of each viewer, by the viewer's own port. */
  readonly sockets = new Map<number, Socket>();
  readonly runReads: (() => void)[] = [];
  readonly journalReads: HeldRead[] = [];
  private hasListened = false;
  private pinger!: () => void;
  private days = 0;
  readonly stores: MemoryStores;
  /** The same stores as the walk of the ending replays takes them. */
  readonly harness: Harness;
  private readonly deps: Deps;

  private constructor() {
    this.stores = createMemoryStores({ now: () => new Date(Date.now() + this.days * DAY_MS) });
    this.deps = memoryDeps(this.stores, CONFIG);
    this.harness = harnessOf(this.stores);
    this.watchListening();
  }

  get server(): Server {
    return this.served;
  }

  get listens(): boolean {
    return this.hasListened;
  }

  /** Makes every connected viewer be pinged, as the floor's own timer would. */
  ping(): void {
    this.pinger();
  }

  static async open(): Promise<ReplayedLiveFloor> {
    const floor = new ReplayedLiveFloor();

    await floor.serve();

    return floor;
  }

  get url(): string {
    return `ws://localhost:${this.server.info.port}`;
  }

  /** Stopping closes the viewers with the floor's own code; the floor that takes its place has the same stores. */
  async restart(): Promise<void> {
    await this.server.stop();
    await this.serve();
  }

  async close(): Promise<void> {
    await this.server.stop();
  }

  async journal(runId: string): Promise<JournalEntry[]> {
    const journal = this.stores.journal();

    return (await journal.since(runId, 0, EVERY_ENTRY))!.items;
  }

  /** A day later every open visit is overdue, and one pass of the floor's loop sweeps. */
  async sweepADayLater(): Promise<void> {
    this.days += 1;
    const loop = buildLoop(this.deps, "replay");

    await loop.pass();
    await loop.stop();
  }

  async settle(): Promise<void> {
    await nextTurn();
    await nextTurn();
  }

  private async serve(): Promise<void> {
    const interval = vi.spyOn(globalThis, "setInterval");

    this.served = await buildServer({ ...this.deps, runs: this.heldRuns(), journal: this.heldJournal() }, () => true);
    const { calls } = interval.mock;

    this.pinger = calls.find(([, every]) => every === PING_MS)![0] as () => void;
    interval.mockRestore();
    this.server.listener.on("connection", (socket: Socket) => this.sockets.set(socket.remotePort!, socket));
    await this.server.start();
  }

  private heldRuns(): Deps["runs"] {
    const { runs } = this.deps;
    const held: Deps["runs"] = Object.create(runs);

    held.get = async (id) => {
      await new Promise<void>((release) => this.runReads.push(release));

      return runs.get(id);
    };

    return held;
  }

  private heldJournal(): Deps["journal"] {
    const { journal } = this.deps;
    const held: Deps["journal"] = Object.create(journal);

    held.since = async (runId, after) => {
      await new Promise<void>((release, reject) => this.journalReads.push({ release, fail: () => reject(new Error("the journal cannot be read")) }));

      return journal.since(runId, after, 1);
    };

    return held;
  }

  private watchListening(): void {
    const { notifier } = this.deps;
    const subscribe = notifier.subscribe.bind(notifier);

    notifier.subscribe = async (id, listener) => {
      const stop = await subscribe(id, listener);

      this.hasListened = true;

      return stop;
    };
  }
}
