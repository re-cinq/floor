// One replay of replicas that start: each step is a process that starts, a statement the database lets go on, or a request to a replica that serves.
import { once } from "node:events";
import { createServer, type AddressInfo, type Server } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { CONFIGS } from "./configs.js";
import { FakeDatabase } from "./fake-database.js";
import { Replica } from "./replica.js";

const POOL_SIZE = 10;
const SETTLE_MS = 10_000;
const HTTP_OK = 200;
const POLL_MS = 2;
const NOTICE_MS = 200;

export interface Given {
  healthDatabase: boolean[];
  healthSchema: number[];
  healthReplica: [string, string][];
  healthConfig: [string, string][];
  healthBadMigration: number[];
  healthOutageLeft: boolean[];
}

export class StartingReplay {
  private readonly replicas = new Map<string, Replica>();
  private readonly probed = new Map<string, [boolean, boolean]>();

  private outageLeft: boolean;

  private constructor(
    private readonly database: FakeDatabase,
    private readonly given: Given,
    private readonly takenPort: Server,
  ) {
    this.outageLeft = given.healthOutageLeft.length > 0;
  }

  static async open(given: Given): Promise<StartingReplay> {
    const database = await FakeDatabase.open();
    const takenPort = createServer();

    takenPort.listen(0);
    await once(takenPort, "listening");
    database.ledger.startAt(given.healthSchema[0]!);
    if (!given.healthDatabase[0]) database.drop(() => false);
    given.healthBadMigration.forEach((failing) => database.ledger.breakBuild(failing));
    const replay = new StartingReplay(database, given, takenPort);

    await replay.bringUp();

    return replay;
  }

  async close(): Promise<void> {
    await Promise.all([...this.replicas.values()].map((replica) => replica.stop()));
    await this.database.close();
    await new Promise((resolve) => this.takenPort.close(resolve));
  }

  async start(name: string): Promise<void> {
    const config = this.given.healthConfig.find(([replica]) => replica === name)?.[1];

    if (!config || this.replicas.has(name)) return;
    const port: Record<string, string> = config === "portTaken" ? { PORT: String((this.takenPort.address() as AddressInfo).port) } : {};
    const replica = await Replica.start({ ...CONFIGS[config]!, ...port, FLOOR_DATABASE_URL: this.database.urlFor(name) });

    this.replicas.set(name, replica);
    await until(() => replica.exited || replica.port !== undefined || this.database.isAtHold(name) || this.database.ledger.isWaiting(name));
  }

  async finishMigrating(name: string): Promise<void> {
    const replica = this.replicas.get(name);

    if (!replica || !this.database.reachable || !this.database.isAtHold(name)) return;
    this.database.goOn(name);
    await until(() => replica.exited || replica.port !== undefined);
  }

  async takeLock(name: string): Promise<void> {
    if (!this.database.reachable || !this.database.ledger.isWaiting(name) || this.database.ledger.lock) return;
    this.database.ledger.grant(name);
    await until(() => this.database.isAtHold(name));
  }

  /** A replica that has not started to serve notices the loss at a step of its own. */
  async dropDatabase(): Promise<void> {
    if (!this.outageLeft) return;
    this.outageLeft = false;
    this.database.drop((name) => this.isStarting(name));
    if ([...this.replicas.keys()].some((name) => this.serving(name))) await sleep(NOTICE_MS);
  }

  async loseDatabase(name: string): Promise<void> {
    if (this.database.reachable || !this.isStarting(name)) return;
    this.database.lose(name);
    await until(() => this.replicas.get(name)!.exited);
  }

  returnDatabase(): void {
    this.database.restore();
  }

  async fillPool(name: string): Promise<void> {
    const replica = this.serving(name);

    if (!replica || this.database.heldBy(name) > 0) return;
    void Promise.all(Array.from({ length: POOL_SIZE }, () => fetch(`${replica.url}/version`, { signal: AbortSignal.timeout(SETTLE_MS) }).catch(() => undefined)));
    await until(() => this.database.heldBy(name) === POOL_SIZE);
  }

  endRequests(name: string): void {
    this.database.endRequests(name);
  }

  async askReadyz(name: string): Promise<void> {
    const replica = this.serving(name);

    if (!replica) return;
    const { status } = await fetch(`${replica.url}/readyz`, { signal: AbortSignal.timeout(SETTLE_MS) });

    this.probed.set(name, [status === HTTP_OK, this.database.reachable]);
    await assertAlive(replica);
  }

  read() {
    const names = this.given.healthReplica.map(([name]) => name);

    return {
      healthReplica: names.map((name) => [name, this.standing(name)]),
      healthDatabase: [this.database.reachable],
      healthSchema: [this.database.ledger.schema],
      healthLock: this.database.ledger.lock ? [this.database.ledger.lock] : [],
      healthMigrated: this.database.ledger.ranMigration(),
      healthBadMigration: this.database.ledger.badMigration ? [this.database.ledger.badMigration] : [],
      healthPoolBusy: this.database.busyPools(),
      healthProbed: [...this.probed].map(([name, answers]) => [name, ...answers]),
      healthOutageLeft: this.outageLeft ? [true] : [],
    };
  }

  /** The replicas the start has past "stopped": those that serve are started to the end, then the one that migrates, then those that wait for it. */
  private async bringUp(): Promise<void> {
    for (const name of this.standingAt("serving")) {
      await this.start(name);
      await this.finishMigrating(name);
    }

    for (const name of [...this.standingAt("migrating"), ...this.standingAt("waiting")]) await this.start(name);
  }

  private standingAt(standing: string): string[] {
    return this.given.healthReplica.filter(([, stands]) => stands === standing).map(([name]) => name);
  }

  private serving(name: string): Replica | undefined {
    const replica = this.replicas.get(name);

    return replica && !replica.exited && replica.port !== undefined ? replica : undefined;
  }

  private isStarting(name: string): boolean {
    const replica = this.replicas.get(name);

    return replica !== undefined && !replica.exited && replica.port === undefined;
  }

  private standing(name: string): string {
    const replica = this.replicas.get(name);

    if (!replica) return "stopped";
    if (replica.exited) return this.gone(name, replica);
    if (replica.port !== undefined) return "serving";

    return this.database.ledger.lock === name ? "migrating" : "waiting";
  }

  /** A replica that is gone either never reached its database or lost it on the way, or it refused: its settings at once, or its port once it had migrated. */
  private gone(name: string, replica: Replica): string {
    const ranWithoutListening = replica.port === undefined && this.database.ledger.ranMigration().some(([ran]) => ran === name);

    if (ranWithoutListening) return "refusedToStart";

    return this.database.connected.has(name) ? "exited" : "refusedToStart";
  }
}

/** H1: GET /healthz answers while the process is up. */
async function assertAlive(replica: Replica): Promise<void> {
  const { status } = await fetch(`${replica.url}/healthz`, { signal: AbortSignal.timeout(SETTLE_MS) });

  if (status !== HTTP_OK) throw new Error(`GET /healthz answered ${status}`);
}

async function until(reached: () => boolean): Promise<void> {
  const deadline = Date.now() + SETTLE_MS;

  while (!reached() && Date.now() < deadline) await sleep(POLL_MS);
}
