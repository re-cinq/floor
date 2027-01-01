// The floor of the journal replays: the real server and loop, and the one thing neither offers, a run whose journal was never written.
import { createMemoryStores, openTestPool, type PgPool } from "@floor/store";
import { memoryDeps } from "../../apps/api/src/deps.js";
import { memoryConfig } from "../../apps/api/src/embed.js";
import { buildLoop } from "../../apps/api/src/engine/loop.js";
import { buildServer } from "../../apps/api/src/server.js";
import { testsOnPostgres } from "../../packages/store/src/test-database.js";
import { SERVICE_TOKEN, floorBackends, type FloorBackend, type ReplayedFloor } from "../floor.js";

export interface JournalBackend {
  name: string;
  empty: () => Promise<ReplayedFloor>;
  /** Leaves the run as the migration that brought the journal found it: with no entry. */
  forgetJournal: (runId: string) => Promise<void>;
  close: () => Promise<void>;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const CONFIG = memoryConfig({ port: 0, serviceToken: SERVICE_TOKEN, visitTokenSecret: "replay-visit-token-secret", holder: "replay" });

function memoryBackend(): JournalBackend {
  let stores = createMemoryStores({ now: () => NOW });

  return {
    name: "memory",
    empty: async () => {
      stores = createMemoryStores({ now: () => NOW });
      const deps = memoryDeps(stores, CONFIG);
      const loop = buildLoop(deps, "replay");

      return { ...deps, loop, server: await buildServer(deps, () => loop.holdsLease()) };
    },
    forgetJournal: async (runId) => {
      const { rowsByRun } = stores.state.journal;

      delete rowsByRun[runId];
    },
    close: async () => {},
  };
}

function postgresBackend(backend: FloorBackend): JournalBackend {
  let pool: PgPool | undefined;

  return {
    name: backend.name,
    empty: () => backend.empty(() => NOW),
    forgetJournal: async (runId) => {
      pool ??= await openTestPool();
      await pool.query("delete from run_feed where run_id = $1", [runId]);
    },
    close: async () => {
      await pool?.end();
      await backend.close();
    },
  };
}

const postgres = testsOnPostgres() ? floorBackends.filter(({ name }) => name === "postgres").map(postgresBackend) : [];

export const journalBackends: JournalBackend[] = [memoryBackend(), ...postgres];
