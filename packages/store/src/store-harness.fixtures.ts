// The store implementations a shared suite runs over. A shared suite seeds and checks only through store methods; what differs per backend (open, reset, close) lives here.
import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import { AssemblyRunStore } from "./assembly-run-store.js";
import { DefinitionsStore } from "./definitions.js";
import { EventStore } from "./events.js";
import type { PgPool } from "./pg.js";
import { openTestPool } from "./test-database.js";

export const FIXED_NOW = new Date("2026-01-01T00:00:00Z");

const RUN_ID_SEQUENCE_DIGITS = 12;

export interface StoreHarness {
  name: string;
  open: () => Promise<void>;
  reset: () => Promise<void>;
  close: () => Promise<void>;
  events: (now?: () => Date) => EventStore;
  runs: (now?: () => Date) => AssemblyRunStore;
  definitions: () => DefinitionsStore;
}

function createPostgresHarness(): StoreHarness {
  let pool: PgPool;

  return {
    name: "postgres",
    open: async () => {
      pool = await openTestPool();
    },
    reset: async () => {
      await pool.query("truncate events, assembly_runs, definitions restart identity cascade");
    },
    close: () => pool.end(),
    events: (now = () => FIXED_NOW) => new EventStore({ connection: pool, now }),
    runs: (now = () => FIXED_NOW) => new AssemblyRunStore({ pool, now }),
    definitions: () => new DefinitionsStore({ connection: pool }),
  };
}

export const storeHarnesses: StoreHarness[] = [createPostgresHarness()];

/** Runs `body` once per store implementation, titled "<title> on <harness name>", with that harness opened, reset before each test and closed after. */
export function describeOnEachStore(title: string, body: (harness: StoreHarness) => void): void {
  describe.each(storeHarnesses)(`${title} on $name`, (harness) => {
    beforeAll(harness.open);
    beforeEach(harness.reset);
    afterAll(harness.close);
    body(harness);
  });
}

let runIdCounter = 0;

export function fakeRunId(): string {
  runIdCounter += 1;

  return `00000000-0000-4000-8000-${String(runIdCounter).padStart(RUN_ID_SEQUENCE_DIGITS, "0")}`;
}
