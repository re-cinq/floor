// Scenarios for the run-store test files, written against the ports so a shared suite runs them on every store implementation; the Postgres-only setupStoreFixture serves the files that still read the pool.
import { afterAll, beforeAll, beforeEach } from "vitest";
import type { PgPool } from "./pg.js";
import { openTestPool } from "./test-database.js";
import { AssemblyRunStore } from "./assembly-run-store.js";
import type { RunStore } from "./run-store.js";
import { DefinitionsStore, type DefinitionCatalog } from "./definitions.js";
import { EventStore, type EventQueue } from "./events.js";
import { FIXED_NOW, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { AgentDefinitionBody, Item, LineBody, StationBody } from "./types.js";

export { FIXED_NOW };

export const REVIEW_LINE: LineBody = {
  entry: "review",
  exit: "done",
  args: { repo: { kind: "git" }, pr_url: { kind: "value", subject: true } },
  nodes: [
    { id: "review", station: "review", bind: { workspace: "repo" } },
    { id: "retrospective" },
    { id: "done" },
  ],
  edges: [
    { from: "review", to: "retrospective", on: "success" },
    { from: "review", to: "retrospective", on: "changes_requested" },
    { from: "review", to: "review", on: "failed", iterationMax: 1 },
    { from: "retrospective", to: "done", on: "always" },
  ],
};

export const REVIEW_STATION: StationBody = {
  kind: "agent",
  agentDefinition: "reviewer",
  outcomes: ["success", "changes_requested", "failed"],
  needs: [
    { name: "workspace", kind: "git" },
    { name: "pr_url", kind: "value" },
  ],
  produces: [
    { name: "review_verdict", kind: "value" },
    { name: "review_findings", kind: "file" },
  ],
};

export const REVIEWER_AGENT_DEFINITION: AgentDefinitionBody = {
  settings: { prompt: "Review {pr_url}.", image: "img:1", timeoutMinutes: 20 },
};

export function startItems(): Record<string, Item> {
  return {
    repo: { kind: "git", ref: "github.com/re-cinq/lore@main", by: "start", sha: "9e1f" },
    pr_url: { kind: "value", ref: "https://github.com/re-cinq/lore/pull/412", by: "start" },
  };
}

/** Starts a run of the seeded review line on `repo`, subject to the pull request `prUrl`; returns its id. */
export async function startReviewRunOn(store: () => RunStore, repo: string, prUrl: string): Promise<string> {
  const { run } = await store().start({
    lineId: "code-review",
    repo,
    startItems: { ...startItems(), pr_url: { kind: "value", ref: prUrl, by: "start" } },
  });

  return run.id;
}

/** The run ids of each page of every run, newest first, walking the cursor from the first page to the last. */
export async function runIdsByPage(store: () => RunStore, limit: number): Promise<string[][]> {
  const pages: string[][] = [];
  let cursor: string | undefined;

  do {
    const page = await store().list({ since: new Date("2019-01-01T00:00:00Z") }, { limit, cursor });

    pages.push(page.items.map((run) => run.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  return pages;
}

export interface RetrospectiveOpened {
  runId: string;
  opened: Awaited<ReturnType<RunStore["openVisit"]>>;
  run: Awaited<ReturnType<RunStore["get"]>>;
  runEvents: string[];
}

/** The ports a run-store scenario reads and writes through; each call hands back a store over the same state. */
export interface RunPorts {
  store: () => RunStore;
  definitions: () => DefinitionCatalog;
  events: () => EventQueue;
}

export interface RunScenarios extends RunPorts {
  seedReviewLine: (line?: LineBody, agent?: AgentDefinitionBody) => Promise<void>;
  /** A one-node line, "digest", whose entry is its exit: a run of it needs no station. */
  seedDigestLine: (args?: LineBody["args"]) => Promise<void>;
  openEntryVisit: (line?: LineBody, agent?: AgentDefinitionBody) => Promise<{ runId: string; visitId: string }>;
  reviewSucceedsIntoRetrospective: () => Promise<RetrospectiveOpened>;
}

/** The payloads of the start events the run has posted for `node`, oldest first. */
export async function startPayloadsOf(events: () => EventQueue, runId: string, node: string): Promise<unknown[]> {
  const all = await events().listByRun(runId);

  return all.filter((event) => event.name === `node.${node}.start`).map((event) => event.payload);
}

export interface StoreFixture extends RunScenarios {
  pool: () => PgPool;
}

/** A line whose run stays open after its start: its first node waits for the loop. */
export function openDigestLine(args: LineBody["args"]): LineBody {
  return { entry: "digest", exit: "done", args, nodes: [{ id: "digest", station: "digest" }, { id: "done" }], edges: [{ from: "digest", to: "done", on: "success" }] };
}

export function runScenarios(harness: StoreHarnessWith<"runs" | "definitions">): RunScenarios {
  return scenariosOn({ store: () => harness.runs(), definitions: () => harness.definitions(), events: () => harness.events() });
}

export function setupStoreFixture(): StoreFixture {
  const pool = registerPoolLifecycle();
  const ports: RunPorts = {
    store: () => new AssemblyRunStore({ pool: pool(), now: () => FIXED_NOW }),
    definitions: () => new DefinitionsStore({ connection: pool() }),
    events: () => new EventStore({ connection: pool(), now: () => FIXED_NOW }),
  };

  return { pool, ...scenariosOn(ports) };
}

function scenariosOn(ports: RunPorts): RunScenarios {
  const { store, definitions, events } = ports;

  const seedReviewLine = async (line: LineBody = REVIEW_LINE, agent: AgentDefinitionBody = REVIEWER_AGENT_DEFINITION): Promise<void> => {
    await definitions().put("line", "code-review", line);
    await definitions().put("station", "review", REVIEW_STATION);
    await definitions().put("agent_definition", "reviewer", agent);
  };

  const seedDigestLine = async (args: LineBody["args"] = {}): Promise<void> => {
    await definitions().put("line", "digest", { entry: "done", exit: "done", args, nodes: [{ id: "done" }], edges: [] } satisfies LineBody);
  };

  const openEntryVisit = async (line: LineBody = REVIEW_LINE, agent?: AgentDefinitionBody): Promise<{ runId: string; visitId: string }> => {
    await seedReviewLine(line, agent);
    const { run } = await store().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });
    const { visit } = await store().openVisit(run.id, "review", 1);

    return { runId: run.id, visitId: visit.id };
  };

  const reviewSucceedsIntoRetrospective = async (): Promise<RetrospectiveOpened> => {
    const { runId, visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" });
    const opened = await store().openVisit(runId, "retrospective", 1);
    const run = await store().get(runId);
    const runEvents = (await events().listByRun(runId)).map((event) => event.name);

    return { runId, opened, run, runEvents };
  };

  return { ...ports, seedReviewLine, seedDigestLine, openEntryVisit, reviewSucceedsIntoRetrospective };
}

function registerPoolLifecycle(): () => PgPool {
  let pool: PgPool;

  beforeAll(async () => {
    pool = await openTestPool();
  });

  beforeEach(async () => {
    await pool.query("truncate definitions, assembly_runs, station_runs, station_run_records, events restart identity cascade");
  });

  afterAll(async () => {
    await pool.end();
  });

  return () => pool;
}
