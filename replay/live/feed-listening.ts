// The two listenings a replayed replica has: the memory store's notifier, refused in front of it, and the Postgres notifier under a role that is not let in.
import { openTestPool, PgRunNotifier, testDatabaseUrl, type PgPool, type RunNotifier } from "@floor/store";
import { testsOnPostgres } from "../../packages/store/src/test-database.js";

export interface Listening {
  notifier: RunNotifier;
  refuse: () => Promise<void>;
  answer: () => Promise<void>;
  close: () => Promise<void>;
}

export interface ListeningBackend {
  name: string;
  open: (real: RunNotifier) => Promise<Listening>;
  close: () => Promise<void>;
}

const LATE_ROLE = `floor_replay_listen_${process.pid}`;
const NO_RETRY_MS = 60_000;

function memoryListening(): ListeningBackend {
  return {
    name: "memory",
    open: async (real) => {
      let refusing = false;

      return {
        notifier: {
          subscribe: async (runId, listener) => (refusing ? Promise.reject(new Error("refused")) : real.subscribe(runId, listener)),
          subscribeFloor: (listener) => real.subscribeFloor(listener),
          close: () => real.close(),
        },
        refuse: async () => void (refusing = true),
        answer: async () => void (refusing = false),
        close: () => real.close(),
      };
    },
    close: async () => {},
  };
}

function postgresListening(): ListeningBackend {
  let pool: PgPool | undefined;

  return {
    name: "postgres",
    open: async () => {
      const opened = (pool ??= await openTestPool());

      await dropLateRole(opened);
      await opened.query(`create role ${LATE_ROLE} nologin password '${new URL(testDatabaseUrl()).password}'`);
      const notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: NO_RETRY_MS });

      return {
        notifier,
        refuse: async () => void (await opened.query(`alter role ${LATE_ROLE} nologin`)),
        answer: async () => void (await opened.query(`alter role ${LATE_ROLE} login`)),
        close: () => notifier.close(),
      };
    },
    close: async () => {
      if (!pool) return;
      await dropLateRole(pool);
      await pool.end();
    },
  };
}

function lateUrl(): string {
  const url = new URL(testDatabaseUrl());

  url.username = LATE_ROLE;

  return url.toString();
}

async function dropLateRole(pool: PgPool): Promise<void> {
  await pool.query(`select pg_terminate_backend(pid) from pg_stat_activity where usename = $1`, [LATE_ROLE]);
  await pool.query(`drop role if exists ${LATE_ROLE}`);
}

export const listeningBackends: ListeningBackend[] = testsOnPostgres() ? [memoryListening(), postgresListening()] : [memoryListening()];
