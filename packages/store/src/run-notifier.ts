// Who is told when a run's journal grows. Postgres tells every connection that listens, so a viewer on one replica hears of what was written through another. One connection listens for the whole process, outside the pool: a pool hands a connection back, and a listener must keep its own.
import postgres from "pg";

const CHANNEL = "floor_run_feed";
const FIRST_RETRY_MS = 250;
const LONGEST_RETRY_MS = 10_000;
const BACKOFF = 2;

export interface RunListener {
  /** The run's journal has something new. */
  changed: () => void;
  /** Notices may have been missed, the connection having been lost: read the journal again from your own cursor. */
  resync: () => void;
}

export interface FloorNotice {
  run: string;
  kind: string;
}

export interface FloorListener {
  /** Something happened in a run, anywhere on the floor. */
  told(notice: FloorNotice): void;
  /** Notices may have been missed, the connection having been lost: read the floor again. */
  resync(): void;
}

export interface RunNotifier {
  /** Resolves once listening, so nothing written after it is missed. Returns how to stop. */
  subscribe(runId: string, listener: RunListener): Promise<() => void>;
  /** Resolves once listening. Hears of every run's notices, not one's. Returns how to stop. */
  subscribeFloor(listener: FloorListener): Promise<() => void>;
  close(): Promise<void>;
}

export interface PgRunNotifierDeps {
  connectionString: string;
  /** How long to wait before the first try at listening again; doubled each time after. */
  retryMs?: number;
  onError?: (error: unknown) => void;
}

export const LISTENER_NAME = "floor-run-listener";

export class PgRunNotifier implements RunNotifier {
  private readonly runListeners = new Map<string, Set<RunListener>>();
  private readonly floorListeners = new Set<FloorListener>();
  private listening: Promise<void> | null = null;
  private client: postgres.Client | null = null;
  private schema = "";
  private closed = false;
  private retryMs: number;

  constructor(private readonly deps: PgRunNotifierDeps) {
    this.retryMs = deps.retryMs ?? FIRST_RETRY_MS;
  }

  async subscribe(runId: string, listener: RunListener): Promise<() => void> {
    const ofRun = this.runListeners.get(runId) ?? new Set<RunListener>();

    ofRun.add(listener);
    this.runListeners.set(runId, ofRun);
    await this.listenOnce();

    return () => this.forget(runId, listener);
  }

  async subscribeFloor(listener: FloorListener): Promise<() => void> {
    this.floorListeners.add(listener);
    await this.listenOnce();

    return () => void this.floorListeners.delete(listener);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.runListeners.clear();
    this.floorListeners.clear();
    await this.client?.end();
  }

  private forget(runId: string, listener: RunListener): void {
    const ofRun = this.runListeners.get(runId);

    ofRun?.delete(listener);
    if (ofRun?.size === 0) this.runListeners.delete(runId);
  }

  // Until a first listen succeeds, every listener is waiting on the one try: when it is refused, none of them is left.
  private listenOnce(): Promise<void> {
    this.listening ??= this.listen().catch((error: unknown) => {
      this.listening = null;
      this.runListeners.clear();
      this.floorListeners.clear();
      throw error;
    });

    return this.listening;
  }

  private async listen(): Promise<void> {
    const client = new postgres.Client({ connectionString: this.deps.connectionString, application_name: LISTENER_NAME });

    client.on("notification", (notice) => this.heard(notice.payload ?? ""));
    client.on("error", (error) => this.deps.onError?.(error));
    await client.connect();
    this.schema = await listenOn(client).catch(async (error: unknown) => {
      await client.end();
      throw error;
    });
    this.client = client;
    // Only a connection that listened is lost: a try that failed is its caller's to retry.
    client.on("end", () => this.lost());
  }

  // A database holds more than one floor, a schema each, and a notice is the database's: one from another schema is another floor's.
  private heard(payload: string): void {
    const { schema, run, kind } = JSON.parse(payload) as { schema: string; run: string; kind?: string };

    if (schema !== this.schema) return;
    this.runListeners.get(run)?.forEach((listener) => listener.changed());
    if (kind === undefined || kind === "record") return;
    this.floorListeners.forEach((listener) => listener.told({ run, kind }));
  }

  private lost(): void {
    if (this.closed) return;
    const wait = this.retryMs;

    this.retryMs = Math.min(wait * BACKOFF, LONGEST_RETRY_MS);
    setTimeout(() => void this.listenAgain(), wait);
  }

  private async listenAgain(): Promise<void> {
    if (this.closed) return;

    try {
      await this.listen();
      this.retryMs = this.deps.retryMs ?? FIRST_RETRY_MS;
      this.runListeners.forEach((ofRun) => ofRun.forEach((listener) => listener.resync()));
      this.floorListeners.forEach((listener) => listener.resync());
    } catch (error) {
      this.deps.onError?.(error);
      this.lost();
    }
  }
}

/** Returns the schema the connection listens from. */
async function listenOn(client: postgres.Client): Promise<string> {
  const found = await client.query(`select current_schema() as schema`);

  await client.query(`listen ${CHANNEL}`);

  return (found.rows[0] as { schema: string }).schema;
}
