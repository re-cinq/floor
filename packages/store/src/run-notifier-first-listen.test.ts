import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectionString, describeOnPostgres, setupTestPool } from "./pg-test-pool.js";
import { LISTENER_NAME, PgRunNotifier } from "./run-notifier.js";

const pool = setupTestPool();

const LATE_ROLE = `floor_listen_late_${process.pid}`;
const NO_RETRY_MS = 60_000;
const SOON_MS = 300;
const RETRIES_DONE_MS = 1500;
const SHORT_RETRY_MS = 20;
const REFUSALS = 3;

let notifier: PgRunNotifier;

function lateUrl(): string {
  const url = new URL(connectionString);

  url.username = LATE_ROLE;

  return url.toString();
}

async function dropLateRole(): Promise<void> {
  await pool().query(`drop role if exists ${LATE_ROLE}`);
}

async function listenerConnections(): Promise<number> {
  const { rows } = await pool().query<{ found: string }>(`select count(*) as found from pg_stat_activity where usename = $1 and application_name = $2`, [LATE_ROLE, LISTENER_NAME]);

  return Number(rows[0]!.found);
}

async function notifyOf(runId: string): Promise<void> {
  await pool().query(`select pg_notify('floor_run_feed', json_build_object('schema', current_schema(), 'run', $1::text, 'kind', 'run_started')::text)`, [runId]);
}

interface Subscribing {
  subscribe: (heard: () => void) => Promise<() => void>;
}

const subscribings: (Subscribing & { kind: string })[] = [
  { kind: "subscribe", subscribe: (heard) => notifier.subscribe("run-7", { changed: heard, resync: () => undefined }) },
  { kind: "subscribeFloor", subscribe: (heard) => notifier.subscribeFloor({ told: heard, resync: () => undefined }) },
];

async function failFirstListen({ subscribe }: Subscribing, heard: () => void = () => undefined): Promise<void> {
  await expect(subscribe(heard)).rejects.toThrow(`role "${LATE_ROLE}" is not permitted to log in`);
  await letLateRoleIn();
}

async function letLateRoleIn(): Promise<void> {
  await pool().query(`alter role ${LATE_ROLE} login`);
}

beforeEach(async () => {
  await dropLateRole();
  await pool().query(`create role ${LATE_ROLE} nologin password '${new URL(connectionString).password}'`);
});

async function terminateListeners(): Promise<void> {
  await pool().query(`select pg_terminate_backend(pid) from pg_stat_activity where usename = $1`, [LATE_ROLE]);
}

async function loseListenerUntilRefused(): Promise<void> {
  let refusals = 0;

  await letLateRoleIn();
  notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: SHORT_RETRY_MS, onError: () => refusals++ });
  await notifier.subscribe("run-7", { changed: () => undefined, resync: () => undefined });
  await pool().query(`alter role ${LATE_ROLE} nologin`);
  await terminateListeners();
  await vi.waitFor(() => expect(refusals).toBeGreaterThan(REFUSALS), { timeout: RETRIES_DONE_MS, interval: SHORT_RETRY_MS });
  await letLateRoleIn();
}

async function letRoleInWithoutRightToNameItsSchema(): Promise<void> {
  await pool().query(`revoke execute on function current_schema() from public`);
  await letLateRoleIn();
}

async function listenerConnectionsLeft(): Promise<number> {
  await vi.waitFor(async () => expect(await listenerConnections()).toBe(0)).catch(() => undefined);

  return listenerConnections();
}

afterEach(async () => {
  await pool().query(`grant execute on function current_schema() to public`);
  await notifier.close();
  await terminateListeners();
  await dropLateRole();
});

describeOnPostgres("the run notifier, its first listen refused", () => {
  it.each(subscribings)("tells the next $kind of run-7's notice once the database answers", async (subscribing) => {
    notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: NO_RETRY_MS });
    await failFirstListen(subscribing);
    let told = (): void => undefined;
    const heard = new Promise<string>((resolve) => (told = () => resolve("told")));

    await subscribing.subscribe(told);
    await notifyOf("run-7");

    expect(await heard).toBe("told");
  });

  it.each(subscribings)("opens 1 connection for 2 viewers that $kind at once after the failure", async (subscribing) => {
    notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: NO_RETRY_MS });
    await failFirstListen(subscribing);

    await Promise.all([subscribing.subscribe(() => undefined), subscribing.subscribe(() => undefined)]);

    expect(await listenerConnections()).toBe(1);
  });

  it.each(subscribings)("keeps 1 connection when a new viewer's $kind meets the retry in the background", async (subscribing) => {
    notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: SOON_MS });
    await failFirstListen(subscribing);

    await subscribing.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, RETRIES_DONE_MS));

    expect(await listenerConnections()).toBe(1);
  });

  it.each(subscribings)("tells nothing to the viewer whose $kind was refused", async (subscribing) => {
    notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: NO_RETRY_MS });
    const told: string[] = [];

    await failFirstListen(subscribing, () => told.push("refused"));
    let tell = (): void => undefined;
    const heard = new Promise<void>((resolve) => (tell = resolve));

    await subscribing.subscribe(tell);
    await notifyOf("run-7");
    await heard;

    expect(told).toEqual([]);
  });
});

describeOnPostgres("the run notifier, its listen lost and refused 4 times", () => {
  it("keeps 1 connection once the database lets it back in", async () => {
    await loseListenerUntilRefused();

    await new Promise((resolve) => setTimeout(resolve, RETRIES_DONE_MS));

    expect(await listenerConnections()).toBe(1);
  });
});

describeOnPostgres("the run notifier, its first query refused after it connected", () => {
  it.each(subscribings)("refuses $kind and leaves 0 listener connections", async ({ subscribe }) => {
    await letRoleInWithoutRightToNameItsSchema();
    notifier = new PgRunNotifier({ connectionString: lateUrl(), retryMs: NO_RETRY_MS });

    const answer = await subscribe(() => undefined).then(
      () => "listening",
      (error: Error) => error.message,
    );

    expect({ answer, connections: await listenerConnectionsLeft() }).toEqual({ answer: "permission denied for function current_schema", connections: 0 });
  });
});
