// routingStopDrops on the queue: the events a soup says are waiting are enqueued, the queue drops what a stop drops, and the facts of the dropped events leave the soup.
import type { FloorEvent } from "@floor/store";
import { ABORT, DISPATCH, REPORTED, STATION_TAGS } from "./stopping-queue.js";
import type { VisitName } from "./stopping-facts.js";
import type { ReplayedStores, StoreBackend } from "./stopping-stores.js";

type Soup = Record<string, unknown[]>;

const RUN_IDS: Record<string, string> = { one: "00000000-0000-4000-8000-000000000001", two: "00000000-0000-4000-8000-000000000002" };
const NOW = new Date("2026-01-01T00:00:00Z");

interface Posted {
  fact: string;
  entry: unknown;
  id: string;
}

export async function stopDrops(backend: StoreBackend, run: string, soup: Soup): Promise<Soup> {
  const stores = await backend.empty(() => NOW);
  const held = await postClaimed(stores, soup);
  const posted = [...held, ...(await postWaiting(stores, soup))];

  await stores.events.dropQueued(RUN_IDS[run]!);
  const read = await Promise.all(posted.map(async (one) => ({ ...one, event: (await stores.events.get(one.id))! })));
  const dropped = read.filter(({ event }) => event.droppedAt !== null);

  return Object.fromEntries(Object.entries(soup).map(([fact, entries]) => [fact, entries.filter((entry) => !dropped.some((one) => one.fact === fact && one.entry === entry))]));
}

async function postClaimed(stores: ReplayedStores, soup: Soup): Promise<Posted[]> {
  const posted = await postDispatches(stores, soup, "claimed");

  await stores.events.claim({ names: [DISPATCH], tags: STATION_TAGS, limit: posted.length, claimedBy: "the-holder" });

  return posted;
}

async function postWaiting(stores: ReplayedStores, soup: Soup): Promise<Posted[]> {
  const queued = await postDispatches(stores, soup, "queued");
  const reports = await postEach(stores, soup, "routingReportQueued", (entry) => ({ name: REPORTED, run: runOf(entry as VisitName) }));
  const aborts = await postEach(stores, soup, "routingAbortWaits", (entry) => ({ name: ABORT, run: runOf(entry as VisitName) }));
  const runEvents = await postEach(stores, soup, "routingRunEventWaits", (entry) => {
    const [run, about] = entry as [string, string];

    return { name: `internal.run.${about}`, run };
  });

  return [...queued, ...reports, ...aborts, ...runEvents];
}

async function postDispatches(stores: ReplayedStores, soup: Soup, standing: string): Promise<Posted[]> {
  const entries = entriesIn(soup, "visitDispatch").filter((entry) => (entry as [VisitName, string])[1] === standing);

  return postEach(stores, { visitDispatch: entries }, "visitDispatch", (entry) => ({ name: DISPATCH, run: runOf((entry as [VisitName, string])[0]) }));
}

function entriesIn(soup: Soup, fact: string): unknown[] {
  return new Map(Object.entries(soup)).get(fact) ?? [];
}

function runOf({ stationRun }: VisitName): string {
  return stationRun[0];
}

async function postEach(stores: ReplayedStores, soup: Soup, fact: string, eventOf: (entry: unknown) => { name: string; run: string }): Promise<Posted[]> {
  const posted: Posted[] = [];

  for (const entry of entriesIn(soup, fact)) {
    const { name, run } = eventOf(entry);
    const event: FloorEvent = await stores.events.enqueue({ name, payload: {}, tags: STATION_TAGS.slice(0, 1), runId: RUN_IDS[run] });

    posted.push({ fact, entry, id: event.id });
  }

  return posted;
}
