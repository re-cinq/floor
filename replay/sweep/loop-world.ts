// Two replicas of the floor's loop over one floor, each with the lease or without it, on a clock of sixteen hours to a step.
import { gzipSync } from "node:zlib";
import type { Deps } from "../../apps/api/src/deps.js";
import { buildLoop, type FloorLoop } from "../../apps/api/src/engine/loop.js";
import { deferred } from "../cluster-agent/deferred.js";
import type { FloorBackend, ReplayedFloor } from "../floor.js";

export const OPENED_AT = Date.parse("2026-01-01T00:00:00Z");
const HOURS_TO_A_STEP = 16;
const MS_PER_HOUR = 3_600_000;
export const STEP_MS = HOURS_TO_A_STEP * MS_PER_HOUR;
const HORIZON = 2;

export interface StoredBlob {
  name: string;
  hash: string;
  createdAt: number;
}

interface Replica {
  loop: FloorLoop;
  /** Lets a pass that stopped at its first claim go on; null when none is held. */
  resume: (() => Promise<void>) | null;
}

export class LoopWorld {
  private step = 0;
  private opened!: { floor: ReplayedFloor; runId: string; visitId: string };
  readonly replicas = new Map<string, Replica>();
  readonly blobs: StoredBlob[] = [];
  readonly reaped: { name: string; storedAt: number; reapedStep: number }[] = [];
  private stops = true;
  private failures = true;
  private failNext = false;
  private gate: { reached: () => void; open: Promise<void> } | null = null;

  get floor(): ReplayedFloor {
    return this.opened.floor;
  }

  get runId(): string {
    return this.opened.runId;
  }

  get visitId(): string {
    return this.opened.visitId;
  }

  get stopLeft(): boolean {
    return this.stops;
  }

  get failLeft(): boolean {
    return this.failures;
  }

  get now(): number {
    return this.step;
  }

  readonly stepOf = (moment: number): number => Math.round((moment - OPENED_AT) / STEP_MS);

  private time = () => new Date(OPENED_AT + this.step * STEP_MS);

  /** Two replicas over the reported visit, neither holding the lease. */
  static async open(backend: FloorBackend): Promise<LoopWorld> {
    const world = new LoopWorld();

    await world.reportedVisit(await backend.empty(world.time));
    ["leader", "follower"].forEach((name) => world.replicas.set(name, world.replica(name)));

    return world;
  }

  /** A visit of a person's station that saved its conversation and reported, and a blob nothing names. */
  private async reportedVisit(floor: ReplayedFloor): Promise<void> {
    const { definitions, runs, blobs, records } = floor;

    await definitions.put("station", "reviewer", { kind: "human", outcomes: ["success"], needs: [], produces: [] });
    await definitions.put("line", "reviewed", { entry: "reviewer", exit: "done", args: {}, nodes: [{ id: "reviewer", station: "reviewer" }, { id: "done" }], edges: [{ from: "reviewer", to: "done", on: "success" }] });
    const { run } = await runs.start({ lineId: "reviewed", repo: "r", startItems: {} });

    await floor.loop.pass();
    const [visit] = await runs.visits(run.id);
    const archive = await blobs.putArchive(gzipSync("report"));

    await records.append(visit!.id, [{ kind: "session", body: { ref: archive.hash }, occurredAt: this.time() }]);
    await runs.report(visit!.id, { outcome: "success" });
    await floor.loop.pass();
    await floor.loop.stop();
    const stray = await blobs.put(Buffer.from("stray"), "application/pdf");

    this.blobs.push({ name: "report", hash: archive.hash, createdAt: OPENED_AT }, { name: "stray", hash: stray.hash, createdAt: OPENED_AT });
    this.opened = { floor, runId: run.id, visitId: visit!.id };
  }

  private replica(name: string): Replica {
    return { loop: buildLoop(this.watched(), name), resume: null };
  }

  // The floor as a replica reaches it: its claim may be held, its reap may fail once, and what a reap removed is noted.
  private watched(): Deps {
    const events = around(this.floor.events, "claimExcept", async (claim) => {
      await this.passGate();

      return claim();
    });
    const blobs = around(this.floor.blobs, "reapUnreferenced", async (reap) => this.reaping(reap));

    return { ...this.floor, events, blobs };
  }

  private async passGate(): Promise<void> {
    const gate = this.gate;

    if (!gate) return;
    this.gate = null;
    gate.reached();
    await gate.open;
  }

  private async reaping<Result>(reap: () => Result): Promise<Awaited<Result>> {
    if (this.failNext) {
      this.failNext = false;
      this.failures = false;
      throw new Error("the database went away during the reap");
    }

    const result = await reap();

    await this.noteReaped();

    return result;
  }

  private async noteReaped(): Promise<void> {
    for (const { name, hash, createdAt } of this.blobs) {
      const known = this.reaped.some((each) => each.name === name);

      if (!known && !(await this.floor.blobs.get(hash))) this.reaped.push({ name, storedAt: this.stepOf(createdAt), reapedStep: this.step });
    }
  }

  private anyHolds(): boolean {
    return [...this.replicas.values()].some(({ loop }) => loop.holdsLease());
  }

  passTime(): void {
    this.step = Math.min(this.step + 1, HORIZON);
  }

  /** The leader has taken the lease and made its first pass, which reaps. */
  async leaderPasses(): Promise<void> {
    await this.takeLease("leader");
    await this.pass("leader");
  }

  /** A replica with no lease passes: it takes a free one, and the pass waits there before it drains and reaps. */
  async takeLease(name: string): Promise<void> {
    const replica = this.replicas.get(name)!;

    if (replica.loop.holdsLease()) return;
    const reached = deferred();
    const open = deferred();

    this.gate = { reached: reached.resolve, open: open.promise };
    const passed = replica.loop.pass();

    await Promise.race([reached.promise, passed]);
    this.gate = null;
    if (!replica.loop.holdsLease()) return;

    replica.resume = async () => {
      open.resolve();
      await passed;
    };
  }

  /** The pass of a replica: the one held since it took the lease, or a new one. A free lease is takeLease's to take. */
  async pass(name: string): Promise<void> {
    const replica = this.replicas.get(name)!;
    const { resume } = replica;

    replica.resume = null;
    if (resume) return resume();
    if (replica.loop.holdsLease() || this.anyHolds()) await replica.loop.pass();
  }

  async failReap(name: string): Promise<void> {
    if (!this.failures) return;
    this.failNext = true;
    await this.pass(name).catch(() => undefined);
    this.failNext = false;
  }

  /** The replica that holds the lease is told to stop: its process gives the lease up and ends, and another begins. */
  async stopReplica(name: string): Promise<void> {
    const { loop } = this.replicas.get(name)!;

    if (!this.stops || !loop.holdsLease()) return;
    await loop.stop();
    this.replicas.set(name, this.replica(name));
    this.stops = false;
  }

  /** When the loop of a replica last reaped, which it keeps in its process alone. */
  reapedAt(name: string): Date | null {
    return (this.replicas.get(name)!.loop as unknown as { reapedAt: Date | null }).reapedAt;
  }

  async stop(): Promise<void> {
    for (const { loop } of this.replicas.values()) await loop.stop();
  }
}

// The object with one of its methods wrapped; every other is called on the object itself.
function around<Held extends object, Name extends keyof Held>(held: Held, name: Name, wrap: (call: () => unknown) => unknown): Held {
  return new Proxy(held, {
    get(target, property) {
      const value = Reflect.get(target, property, target) as unknown;

      if (typeof value !== "function") return value;
      const bound = value.bind(target) as (...given: unknown[]) => unknown;

      return property === name ? (...given: unknown[]) => wrap(() => bound(...given)) : bound;
    },
  });
}
