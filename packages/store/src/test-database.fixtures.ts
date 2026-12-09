import { spawnSync } from "node:child_process";
import postgres from "pg";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { thisHostHash } from "./test-database.js";

const SERVER_URL = "postgres://postgres:floor@localhost:5433";
/** Dropping a database forces a checkpoint, which waits out every other worker's writes while the whole suite runs. */
export const CHECKPOINT_UNDER_LOAD_TIMEOUT_MS = 60_000;

export const ownHost = thisHostHash();
export const otherHost = ownHost === "ffffffff" ? "eeeeeeee" : "ffffffff";

export function serverDatabaseUrl(name: string): string {
  return `${SERVER_URL}/${name}`;
}

export function deadPid(): number | undefined {
  return spawnSync(process.execPath, ["-e", ""]).pid;
}

export interface ScratchServer {
  admin: postgres.Client;
  existing: () => Promise<string[]>;
  workerName: (suite: string, host: string, pid: number | undefined, worker?: number) => string;
}

export function useScratchServer(base: string): ScratchServer {
  const priorEnv = { ...process.env };
  const admin = new postgres.Client({ connectionString: serverDatabaseUrl("postgres") });

  async function existing(): Promise<string[]> {
    const { rows } = await admin.query<{ datname: string }>(`select datname from pg_database where datname like $1 order by datname`, [`${base}%`]);

    return rows.map((row) => row.datname);
  }

  async function dropAll(): Promise<void> {
    for (const name of await existing()) {
      await admin.query(`alter database "${name}" is_template false`);
      await admin.query(`drop database if exists "${name}" with (force)`);
    }
  }

  beforeAll(async () => {
    process.env.FLOOR_TEST_DATABASE_URL = serverDatabaseUrl(base);
    await admin.connect();
    await dropAll();
  }, CHECKPOINT_UNDER_LOAD_TIMEOUT_MS);

  beforeEach(dropAll, CHECKPOINT_UNDER_LOAD_TIMEOUT_MS);

  afterAll(async () => {
    await dropAll();
    await admin.end();
    process.env = priorEnv;
  }, CHECKPOINT_UNDER_LOAD_TIMEOUT_MS);

  return { admin, existing, workerName: (suite, host, pid, worker = 1) => `${base}_${suite}_h${host}_r${pid}_w${worker}` };
}
