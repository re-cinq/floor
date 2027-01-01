// A database of the replay's own that speaks the Postgres wire protocol, so the floor's process, pools and migration run unchanged against it. It keeps the migration lock, the applied migrations and their transactions; a step decides when a held statement goes on.
import { once } from "node:events";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { Connection, type Answer } from "./fake-connection.js";
import { MigrationLedger } from "./ledger.js";

const POOL_SIZE = 10;
const BOOL_TYPE = 16;
const INT4_TYPE = 23;

const DONE: Answer = { rows: [], tag: "SELECT 0" };
const NOT_ACQUIRED: Answer = { columns: [["acquired", BOOL_TYPE]], rows: [["f"]], tag: "SELECT 1" };
const ONE_ROW: Answer = { columns: [["?column?", INT4_TYPE]], rows: [["1"]], tag: "SELECT 1" };
const NO_ROW: Answer = { columns: [["?column?", INT4_TYPE]], rows: [], tag: "SELECT 0" };

interface Held {
  replica: string;
  release: () => void;
}

export class FakeDatabase {
  readonly ledger = new MigrationLedger();
  readonly connected = new Set<string>();
  private isReachable = true;
  private readonly atHold = new Map<string, () => void>();
  private held: Held[] = [];
  private readonly sockets = new Map<Socket, Connection>();
  private readonly statements: [RegExp, (replica: string, params: string[]) => Answer | Promise<Answer>][] = [
    [/^select pg_advisory_lock/, (replica) => this.ledger.takeLock(replica).then(() => DONE)],
    [/^select pg_advisory_unlock/, (replica) => this.freeLock(replica)],
    [/^select pg_try_advisory_lock/, () => NOT_ACQUIRED],
    [/^create table if not exists schema_migrations/, (replica) => this.holdMigration(replica)],
    [/^select 1 from schema_migrations/, (...[, [name]]) => (this.ledger.isApplied(name!) ? ONE_ROW : NO_ROW)],
    [/^insert into schema_migrations/, (replica, [name]) => this.record(replica, name!)],
    [/^select 1$/, () => ONE_ROW],
    [/\bfrom clusters\b/i, (replica) => this.holdRequest(replica)],
    [/^commit\b/, (replica) => this.end(() => this.ledger.commit(replica))],
    [/^rollback\b/, (replica) => this.end(() => this.ledger.rollback(replica))],
    [/^(set|reset|begin)\b/, () => DONE],
  ];

  private constructor(private readonly server: Server) {}

  static async open(): Promise<FakeDatabase> {
    const server = createServer();
    const database = new FakeDatabase(server);

    server.on("connection", (socket) => database.serve(socket));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");

    return database;
  }

  get reachable(): boolean {
    return this.isReachable;
  }

  urlFor(replica: string): string {
    return `postgres://floor:floor@127.0.0.1:${(this.server.address() as AddressInfo).port}/${replica}`;
  }

  isAtHold(replica: string): boolean {
    return this.atHold.has(replica);
  }

  goOn(replica: string): void {
    this.atHold.get(replica)?.();
    this.atHold.delete(replica);
  }

  busyPools(): string[] {
    return [...new Set(this.held.map(({ replica }) => replica))].filter((replica) => this.heldBy(replica) === POOL_SIZE);
  }

  heldBy(replica: string): number {
    return this.held.filter((statement) => statement.replica === replica).length;
  }

  endRequests(replica: string): void {
    this.held.filter((statement) => statement.replica === replica).forEach(({ release }) => release());
    this.held = this.held.filter((statement) => statement.replica !== replica);
  }

  /** A connection that is kept is noticed as lost only when a step says so. */
  drop(keeps: (replica: string) => boolean): void {
    this.isReachable = false;
    this.connectionsOf((replica) => !keeps(replica)).forEach((socket) => socket.destroy());
  }

  lose(replica: string): void {
    this.atHold.delete(replica);
    this.connectionsOf((name) => name === replica).forEach((socket) => socket.destroy());
  }

  restore(): void {
    this.isReachable = true;
  }

  async close(): Promise<void> {
    this.connectionsOf(() => true).forEach((socket) => socket.destroy());
    await new Promise((resolve) => this.server.close(resolve));
  }

  private serve(socket: Socket): void {
    const connection = new Connection(socket, {
      connect: (replica) => {
        this.connected.add(replica);

        return this.isReachable;
      },
      answer: (replica, statement, params) => this.answer(replica, statement, params),
    });

    this.sockets.set(socket, connection);
    socket.on("close", () => {
      this.sockets.delete(socket);
      if (this.connectionsOf((name) => name === connection.replica).length === 0) this.ledger.forget(connection.replica);
    });
  }

  private connectionsOf(picked: (replica: string) => boolean): Socket[] {
    return [...this.sockets].filter(([, connection]) => picked(connection.replica)).map(([socket]) => socket);
  }

  private answer(replica: string, statement: string, params: string[]): Answer | Promise<Answer> {
    if (this.ledger.isMigration(statement)) return this.apply(replica, statement);
    const known = this.statements.find(([pattern]) => pattern.test(statement));

    return known ? known[1](replica, params) : { error: `the replay's database has no answer to: ${statement}` };
  }

  private freeLock(replica: string): Answer {
    this.ledger.freeLock(replica);

    return DONE;
  }

  private holdMigration(replica: string): Promise<Answer> {
    return new Promise((resolve) => this.atHold.set(replica, () => resolve(DONE)));
  }

  private apply(replica: string, statement: string): Answer {
    return this.ledger.apply(replica, statement) ? DONE : { error: "the migration of the replay's build fails" };
  }

  private end(transaction: () => void): Answer {
    transaction();

    return DONE;
  }

  private record(replica: string, name: string): Answer {
    this.ledger.record(replica, name);

    return DONE;
  }

  private holdRequest(replica: string): Promise<Answer> {
    return new Promise((resolve) => this.held.push({ replica, release: () => resolve(DONE) }));
  }
}
