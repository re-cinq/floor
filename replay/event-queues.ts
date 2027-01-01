// The two event queues a replay runs on, each with a way to ask what a claim would be given without taking it.
import type postgres from "pg";
import { openTestPool, testsOnPostgres } from "../packages/store/src/test-database.js";
import { EventStore, type EventQueue, type FloorEvent } from "../packages/store/src/events.js";
import { createMemoryEventState, MemoryEventStore } from "../packages/store/src/memory-events.js";

export type ClaimRequest = Parameters<EventQueue["claim"]>[0];

export interface ReplayedQueue {
  queue: EventQueue;
  wouldClaim: (request: ClaimRequest) => Promise<FloorEvent[]>;
}

export interface QueueBackend {
  name: string;
  /** An empty queue on the given clock. */
  empty: (now: () => Date) => Promise<ReplayedQueue>;
  close: () => Promise<void>;
}

function memoryBackend(): QueueBackend {
  return {
    name: "memory",
    empty: async (now) => {
      const state = createMemoryEventState();
      const over = (seen: typeof state) => new MemoryEventStore({ state: seen, now, settledAt: () => null });

      return { queue: over(state), wouldClaim: (request) => over(structuredClone(state)).claim(request) };
    },
    close: async () => {},
  };
}

/** Each replay is one transaction that is rolled back: the table is emptied inside it, and there is no commit to wait for. */
function postgresBackend(): QueueBackend {
  let opened: Promise<postgres.PoolClient> | undefined;
  let pool: postgres.Pool | undefined;

  const open = async () => {
    pool = await openTestPool();

    return pool.connect();
  };

  return {
    name: "postgres",
    empty: async (now) => {
      const client = await (opened ??= open());
      const queue = new EventStore({ connection: client, now });

      // Earlier files on the same database may have committed events, which a claim here would be given.
      await client.query("rollback; begin; delete from events");

      return {
        queue,
        wouldClaim: async (request) => {
          await client.query("savepoint probe");

          return queue.claim(request).finally(() => client.query("rollback to savepoint probe"));
        },
      };
    },
    close: async () => {
      (await opened)?.release();
      await pool?.end();
    },
  };
}

export const queueBackends: QueueBackend[] = testsOnPostgres() ? [memoryBackend(), postgresBackend()] : [memoryBackend()];
