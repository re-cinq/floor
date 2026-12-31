// What the stores hold of the runs and their missing costs, said as the facts of the model.
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { MemoryStores } from "../../packages/store/src/memory-stores.js";
import type { Run } from "../../packages/store/src/types.js";
import { AGENT_NODE } from "./own-events-lines.js";

const RUN_NAMES = ["one", "two"];

const PAGE = { limit: 10 };

export interface Seeded {
  name: string;
  runId: string;
}

interface NamedRun {
  name: string;
  run: Run;
}

export async function pendingCostMissing(stores: MemoryStores, runId: string): Promise<FloorEvent | undefined> {
  const raised = await costMissingOf(stores, runId);

  return raised.find((event) => event.ackedAt === null);
}

export async function runIdOf(stores: MemoryStores, seeded: Seeded, name: string): Promise<string | undefined> {
  const runs = await namedRuns(stores, seeded);

  const named = new Map(runs.map((held) => [held.name, held.run.id]));

  return named.get(name);
}

export async function factsOf(stores: MemoryStores, seeded: Seeded) {
  const [runs, lines] = await Promise.all([namedRuns(stores, seeded), stores.definitions().linesStartedBy("internal.cost.missing")]);

  return {
    run: runs.map(({ name, run }) => [name, run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]),
    idleRun: RUN_NAMES.filter((name) => !runs.some((held) => held.name === name)),
    visit: (await Promise.all(runs.map((held) => agentVisitsOf(stores, held)))).flat(),
    startsOnCostMissing: lines.map((line) => line.id),
    startedOnCostMissing: await startedBy(stores, runs, seeded),
    costMissingHeard: await heardOf(stores, runs),
  };
}

/** The run begun by hand keeps the name the model gave it; the others are named in the order the store lists them. */
async function namedRuns(stores: MemoryStores, seeded: Seeded): Promise<NamedRun[]> {
  const { items: held } = await stores.runs().list({}, PAGE);
  const others = held.filter((run) => run.id !== seeded.runId);
  const free = RUN_NAMES.filter((name) => name !== seeded.name);
  const first = held.filter((run) => run.id === seeded.runId).map((run) => ({ name: seeded.name, run }));

  return [...first, ...others.map((run, index) => ({ name: free[index] ?? `unexpected ${index}`, run }))];
}

async function agentVisitsOf(stores: MemoryStores, { name, run }: NamedRun) {
  const visits = await stores.runs().visits(run.id);

  return visits
    .filter((visit) => visit.nodeId === AGENT_NODE)
    .map((visit) => [{ stationRun: [name, AGENT_NODE, visit.iteration] }, visit.report === null ? "open" : "succeeded"]);
}

async function startedBy(stores: MemoryStores, runs: NamedRun[], seeded: Seeded) {
  const starts = await Promise.all(runs.map(async ({ name, run }) => ({ name, id: run.id, start: await stores.runs().startOf(run.id) })));
  const inherited = starts.filter(({ id, start }) => id !== seeded.runId && start?.kind === "schedule");

  return inherited.map(({ name }) => [name, seeded.name]);
}

async function heardOf(stores: MemoryStores, runs: NamedRun[]): Promise<string[]> {
  const heard = await Promise.all(runs.map(async ({ name, run }) => ({ name, raised: await costMissingOf(stores, run.id) })));

  return heard.filter(({ raised }) => raised.some((event) => event.ackedAt !== null)).map(({ name }) => name);
}

async function costMissingOf(stores: MemoryStores, runId: string) {
  const events = await stores.events().listByRun(runId);

  return events.filter((event) => event.name === "internal.cost.missing");
}
