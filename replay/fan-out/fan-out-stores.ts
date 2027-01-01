// The stores a replay runs on, each brought back to a run it seeded once: a run near the ceiling holds some 200 visits, too many to report anew for every step.
import type postgres from "pg";
import { AssemblyRunStore } from "../../packages/store/src/assembly-run-store.js";
import { DefinitionsStore } from "../../packages/store/src/definitions.js";
import { EventStore, type EventQueue } from "../../packages/store/src/events.js";
import { createMemoryStores, type MemoryState } from "../../packages/store/src/memory-stores.js";
import { openTestPool, testsOnPostgres } from "../../packages/store/src/test-database.js";
import { runAtSource, type FloorStores, type SourceStart } from "./fan-out-lines.js";

export interface Floor extends FloorStores {
  events: () => EventQueue;
}

export interface Seeded {
  floor: Floor;
  runId: string;
}

export interface FanOutBackend {
  name: string;
  /** The stores holding only the run brought to that visit of its source. */
  atSource: (source: SourceStart) => Promise<Seeded>;
  close: () => Promise<void>;
}

const now = () => new Date("2026-01-01T00:00:00Z");

const HELD_SCHEMA = "replay_fan_out";

const keyOf = ({ iteration, afterRound }: SourceStart) => `${iteration}${afterRound ? "_after_round" : ""}`;

function memoryBackend(): FanOutBackend {
  const held = new Map<string, { state: MemoryState; runId: string }>();

  const seed = async (source: SourceStart) => {
    const stores = createMemoryStores({ now });

    return { state: stores.state, runId: await runAtSource(stores, source) };
  };

  return {
    name: "memory",
    atSource: async (source) => {
      const seeded = held.get(keyOf(source)) ?? (await seed(source));

      held.set(keyOf(source), seeded);

      return { floor: createMemoryStores({ now, state: structuredClone(seeded.state) }), runId: seeded.runId };
    },
    close: async () => {},
  };
}

interface Table {
  name: string;
  columns: string;
  /** The identity column whose counter is set past the rows copied back; null for a table with none. */
  counted: string | null;
}

class HeldDatabase {
  private readonly held = new Map<string, string>();

  private constructor(private readonly pool: postgres.Pool, private readonly tables: Table[]) {}

  static async open(): Promise<HeldDatabase> {
    const pool = await openTestPool();
    const { rows } = await pool.query<Table>(
      `select table_name as name, string_agg(quote_ident(column_name), ', ') as columns, max(column_name) filter (where is_identity = 'YES') as counted from information_schema.columns
       where table_schema = 'public' and table_name <> 'schema_migrations' and is_generated = 'NEVER' group by table_name`,
    );

    await pool.query(`drop schema if exists ${HELD_SCHEMA} cascade; create schema ${HELD_SCHEMA}`);

    return new HeldDatabase(pool, rows);
  }

  async atSource(source: SourceStart): Promise<Seeded> {
    const kept = this.held.get(keyOf(source));

    if (kept) await this.bringBack(keyOf(source));

    return { floor: this.floor(), runId: kept ?? (await this.keep(source)) };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private floor(): Floor {
    const { pool } = this;

    return {
      runs: () => new AssemblyRunStore({ pool, now }),
      definitions: () => new DefinitionsStore({ connection: pool }),
      events: () => new EventStore({ connection: pool, now }),
    };
  }

  private async keep(source: SourceStart): Promise<string> {
    await this.rewrite([]);
    const runId = await runAtSource(this.floor(), source);
    const key = keyOf(source);

    await this.pool.query(this.tables.map(({ name }) => `create table ${HELD_SCHEMA}.${name}_${key} as table public.${name}`).join("; "));
    this.held.set(key, runId);

    return runId;
  }

  private async bringBack(key: string): Promise<void> {
    const copies = this.tables.map(({ name, columns }) => `insert into public.${name} (${columns}) overriding system value select ${columns} from ${HELD_SCHEMA}.${name}_${key}`);
    const counters = this.tables.flatMap(({ name, counted }) =>
      counted === null ? [] : [`select setval(pg_get_serial_sequence('public.${name}', '${counted}'), coalesce(max(${counted}), 0) + 1, false) from public.${name}`],
    );

    await this.rewrite([...copies, ...counters]);
  }

  // Delete, not truncate: the tables hold a few hundred rows at most, and truncate rewrites a file for each. Replication role "replica" keeps foreign keys and triggers from firing, so any order will do.
  private async rewrite(statements: string[]): Promise<void> {
    const emptying = this.tables.map(({ name }) => `delete from public.${name}`);

    await this.pool.query(["begin", "set local session_replication_role = replica", "set local synchronous_commit = off", ...emptying, ...statements, "commit"].join("; "));
  }
}

function postgresBackend(): FanOutBackend {
  let opened: Promise<HeldDatabase> | undefined;

  return {
    name: "postgres",
    atSource: async (source) => (await (opened ??= HeldDatabase.open())).atSource(source),
    close: async () => {
      await (await opened)?.close();
    },
  };
}

export const fanOutBackends: FanOutBackend[] = testsOnPostgres() ? [memoryBackend(), postgresBackend()] : [memoryBackend()];
