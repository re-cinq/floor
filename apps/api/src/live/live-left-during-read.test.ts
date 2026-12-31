import { once } from "node:events";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { LISTENER_NAME } from "@floor/store";
import { setupTestServer } from "../test-server.js";
import { workStarted } from "../test-fixtures.js";
import { answerTo, watch } from "./live-fixtures.js";

const { server, deps, pool } = setupTestServer({ live: { viewersPerRun: 2 } });

const LISTENING_SHOWS_MS = 1000;
const LOOK_EVERY_MS = 50;

beforeAll(async () => {
  await server().start();
});

async function leaveDuringLockedRead(runId: string): Promise<void> {
  const holder = await pool().connect();

  await holder.query("begin");
  await holder.query("lock table assembly_runs in access exclusive mode");
  const viewer = watch({ floor: server(), runId });

  await once(viewer.socket, "open");
  await vi.waitFor(async () => expect(await countOfActivity("wait_event_type = 'Lock'")).toBe(1));
  viewer.socket.close();
  await viewer.closed;
  await vi.waitFor(async () => expect(await openConnections()).toBe(0));
  await holder.query("rollback");
  holder.release();
}

async function listensWithin(patienceMs: number): Promise<boolean> {
  for (let waited = 0; waited < patienceMs; waited += LOOK_EVERY_MS) {
    if ((await countOfActivity("application_name = $1", [LISTENER_NAME])) > 0) return true;
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }

  return false;
}

async function countOfActivity(where: string, values: string[] = []): Promise<number> {
  const { rows } = await pool().query<{ found: string }>(`select count(*) as found from pg_stat_activity where datname = current_database() and ${where}`, values);

  return Number(rows[0]!.found);
}

function openConnections(): Promise<number> {
  return new Promise((resolve, reject) => server().listener.getConnections((error, count) => (error ? reject(error) : resolve(count))));
}

describe("GET /assembly-runs/:id/live, left while the run was read", () => {
  it("starts no listening for it, and serves the next 2 viewers of a run that may have 2", async () => {
    const { runId } = await workStarted(deps());

    await leaveDuringLockedRead(runId);
    const listening = await listensWithin(LISTENING_SHOWS_MS);
    const next = [watch({ floor: server(), runId })];
    const answers = [await answerTo(next[0]!)];

    next.push(watch({ floor: server(), runId }));
    answers.push(await answerTo(next[1]!));
    next.forEach((viewer) => viewer.socket.close());

    expect({ listening, answers }).toEqual({ listening: false, answers: ["served", "served"] });
  });
});
