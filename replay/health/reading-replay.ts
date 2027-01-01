// One replay of the scrapes of one replica: the real server over memory stores on a clock of the replay's own. Each read of the numbers is held at the store until a step ends it, and fails while the database cannot be reached.
import type { Server } from "@hapi/hapi";
import { createMemoryStores } from "@floor/store";
import { memoryDeps } from "../../apps/api/src/deps.js";
import { memoryConfig } from "../../apps/api/src/embed.js";
import { buildServer } from "../../apps/api/src/server.js";

const REPLICA = "first";
const STEP_MS = 30_000;
const EPOCH = Date.parse("2026-01-01T00:00:00Z");
const HTTP_UNAVAILABLE = 503;
const HTTP_OK = 200;
const MS_PER_SECOND = 1000;
const AGE = /^floor_metrics_age_seconds (\d+)$/m;

const CONFIG = memoryConfig({ port: 0, serviceToken: "replay-service-token", visitTokenSecret: "replay-visit-secret", holder: "replay" });

type Kept = "nothing" | { keptFrom: number };
type Last = "never" | { endedAt: number };
type Answer = "error" | "unavailable" | { numbersAged: number };

interface Read {
  beganAt: number;
  end: () => Promise<void>;
}

export class ReadingReplay {
  private step = 0;
  private reachable = true;
  private outageLeft = true;
  private kept: Kept = "nothing";
  private last: Last = "never";
  private running: Read[] = [];
  private readonly began: [string, number, Last][] = [];
  private readonly failed = new Map<string, [string, Kept]>();
  private scraped?: [string, Answer, { heldThen: [Kept, boolean] }];

  private constructor(private server?: Server) {}

  static async open(): Promise<ReadingReplay> {
    const replay = new ReadingReplay();
    const now = () => new Date(EPOCH + replay.step * STEP_MS);
    const stores = createMemoryStores({ now });
    const deps = memoryDeps(stores, CONFIG);
    const { runs } = deps;
    const metrics = runs.metrics.bind(runs);

    runs.metrics = async (now) => {
      await replay.heldRead();

      return metrics(now);
    };

    replay.server = await buildServer(deps, () => false);

    return replay;
  }

  async close(): Promise<void> {
    await this.server!.stop();
  }

  passTime(): void {
    this.step += 1;
  }

  drop(): void {
    if (!this.outageLeft) return;
    this.outageLeft = false;
    this.reachable = false;
  }

  returnDatabase(): void {
    this.reachable = true;
  }

  /** A scrape that starts a read with nothing kept waits for it, and the replica of the model ends it in the same step. */
  async scrape(): Promise<void> {
    const held = this.kept;
    const readsBefore = this.began.length;
    const answered = this.server!.inject({ method: "GET", url: "/metrics" });

    await new Promise((resolve) => setImmediate(resolve));
    const due = this.began.length > readsBefore;

    if (due && held === "nothing") await this.endRead();
    const { statusCode, payload } = await answered;

    this.scraped = [REPLICA, answerOf(statusCode, payload), { heldThen: [held, due] }];
  }

  async endRead(): Promise<void> {
    await this.running.shift()?.end();
  }

  read() {
    return {
      now: [this.step],
      healthDatabase: [this.reachable],
      healthOutageLeft: this.outageLeft ? [true] : [],
      healthNumbers: [[REPLICA, this.kept]],
      healthLastRead: [[REPLICA, this.last]],
      healthReading: this.running.map(({ beganAt }) => [REPLICA, beganAt]),
      healthScraped: this.scraped ? [this.scraped] : [],
      healthReadBegan: this.began,
      healthReadFailed: [...this.failed.values()],
    };
  }

  /** Holds a read of the numbers until it is ended, and notes what the replica then keeps and when its last read ended. */
  private heldRead(): Promise<void> {
    const beganAt = this.step;

    this.began.push([REPLICA, beganAt, this.last]);

    return new Promise((resolve, reject) => {
      this.running.push({
        beganAt,
        end: async () => {
          this.finish(beganAt, resolve, reject);
          await new Promise((done) => setImmediate(done));
        },
      });
    });
  }

  private finish(beganAt: number, resolve: () => void, reject: (error: Error) => void): void {
    this.last = { endedAt: this.step };
    if (!this.reachable) return this.fail(reject);
    this.kept = { keptFrom: beganAt };
    resolve();
  }

  private fail(reject: (error: Error) => void): void {
    this.failed.set(JSON.stringify(this.kept), [REPLICA, this.kept]);
    reject(new Error("the database cannot be reached"));
  }
}

function answerOf(statusCode: number, payload: string): Answer {
  if (statusCode === HTTP_UNAVAILABLE) return "unavailable";
  if (statusCode !== HTTP_OK) return "error";

  return { numbersAged: Number(AGE.exec(payload)![1]) / (STEP_MS / MS_PER_SECOND) };
}
