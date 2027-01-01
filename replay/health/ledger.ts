// What the replay's database keeps of migrating: the applied migrations, what each replica applied, and the one advisory lock with those that wait for it.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS_DIR = join(import.meta.dirname, "../../packages/store/migrations");
/** The build ships this many more migrations than the database was given before the replay. */
const PENDING_COUNT = 2;
const FILES = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql")).sort();
const PENDING = FILES.slice(-PENDING_COUNT);
/** The text of each pending file, with its number among them. */
const NUMBERS = new Map(PENDING.map((name, index) => [readFileSync(join(MIGRATIONS_DIR, name), "utf8"), index + 1]));

interface Waiting {
  replica: string;
  grant: () => void;
}

export class MigrationLedger {
  private failing?: number;
  private holder?: string;
  private queue: Waiting[] = [];
  private readonly applied = new Set<string>(FILES.slice(0, -PENDING_COUNT));
  private readonly counts = new Map<string, number>();
  private readonly ran = new Map<string, number>();
  private readonly failed = new Set<string>();
  private readonly uncommitted = new Map<string, string[]>();

  get lock(): string | undefined {
    return this.holder;
  }

  get badMigration(): number | undefined {
    return this.failing;
  }

  get schema(): number {
    return PENDING.filter((name) => this.applied.has(name)).length;
  }

  /** The database has the first of the pending files already. */
  startAt(schema: number): void {
    PENDING.slice(0, schema).forEach((name) => this.applied.add(name));
  }

  breakBuild(failing: number): void {
    this.failing = failing;
  }

  ranMigration(): [string, number][] {
    return [...this.ran];
  }

  isMigration(statement: string): boolean {
    return NUMBERS.has(statement);
  }

  isApplied(name: string): boolean {
    return this.applied.has(name);
  }

  isWaiting(replica: string): boolean {
    return this.queue.some((waiting) => waiting.replica === replica);
  }

  /** A free lock is taken at once; a held one is given when a step grants it. */
  takeLock(replica: string): Promise<void> {
    if (!this.holder) {
      this.holder = replica;

      return Promise.resolve();
    }

    return new Promise((grant) => this.queue.push({ replica, grant }));
  }

  grant(replica: string): void {
    const next = this.queue.find((waiting) => waiting.replica === replica);

    if (!next || this.holder) return;
    this.queue = this.queue.filter((waiting) => waiting !== next);
    this.holder = replica;
    next.grant();
  }

  freeLock(replica: string): void {
    this.holder = undefined;
    if (!this.failed.has(replica)) this.ran.set(replica, this.counts.get(replica) ?? 0);
  }

  forget(replica: string): void {
    this.uncommitted.delete(replica);
    this.queue = this.queue.filter((waiting) => waiting.replica !== replica);
    if (this.holder === replica) this.holder = undefined;
  }

  /** False when the migration file fails. */
  apply(replica: string, statement: string): boolean {
    const fails = NUMBERS.get(statement) === this.failing;

    if (fails) this.failed.add(replica);

    return !fails;
  }

  record(replica: string, name: string): void {
    this.uncommitted.set(replica, [...(this.uncommitted.get(replica) ?? []), name]);
  }

  commit(replica: string): void {
    const names = this.uncommitted.get(replica) ?? [];

    names.forEach((name) => this.applied.add(name));
    this.counts.set(replica, (this.counts.get(replica) ?? 0) + names.length);
    this.uncommitted.delete(replica);
  }

  rollback(replica: string): void {
    this.uncommitted.delete(replica);
  }
}
