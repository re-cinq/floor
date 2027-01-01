import { createMemoryStores, type MemoryStores, type Run, type RunJournal } from "@floor/store";
import { describe, expect, it } from "vitest";
import { workStarted } from "../test-fixtures.js";
import { RunFeed, type Viewer } from "./run-feed.js";

const TURN = { kind: "turn" as const, body: {}, occurredAt: new Date("2026-01-01T00:00:00Z") };
const UNTIL_REOPENED = ["visit_opened", "run_settled", "run_reopened", "visit_reported", "visit_opened"];

interface Settled {
  stores: MemoryStores;
  asRead: Run;
}

function delivered(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function settledThenRead(): Promise<Settled> {
  const stores = createMemoryStores();
  const { runId } = await workStarted({ definitions: stores.definitions(), runs: stores.runs() });

  await stores.runs().cancel(runId, "no longer wanted");

  return { stores, asRead: (await stores.runs().get(runId))! };
}

async function reopened({ stores, asRead }: Settled): Promise<string> {
  const { visit } = await stores.runs().openVisitByHand(asRead.id, "work", "ana");

  return visit.id;
}

function heldBack(journal: RunJournal): { journal: RunJournal; hold: () => () => void } {
  let released = Promise.resolve();

  const since: RunJournal["since"] = async (...asked) => {
    await released;

    return journal.since(...asked);
  };

  const hold = (): (() => void) => {
    let release = (): void => undefined;

    released = new Promise((resolve) => (release = resolve));

    return release;
  };

  return { journal: { since } as RunJournal, hold };
}

async function fedFromTheStart({ stores, asRead }: Settled, journal = stores.journal()): Promise<string[]> {
  const collected: string[] = [];
  const viewer: Viewer = {
    send: (frame) => void collected.push(frame.type),
    close: ({ code }) => void collected.push(`closed ${code}`),
  };

  await new RunFeed({ journal, notifier: stores.notifier }, { run: asRead, after: 0, viewer }).start();

  return collected;
}

describe("RunFeed, for a run reopened after it was read as settled", () => {
  it("ends the replay with caught_up and stays open", async () => {
    const settled = await settledThenRead();

    await reopened(settled);

    expect(await fedFromTheStart(settled)).toEqual([...UNTIL_REOPENED, "caught_up"]);
  });

  it("sends a record journalled after caught_up", async () => {
    const settled = await settledThenRead();
    const { stores } = settled;
    const visitId = await reopened(settled);
    const collected = await fedFromTheStart(settled);

    await stores.records().append(visitId, [TURN]);
    await delivered();

    expect(collected).toEqual([...UNTIL_REOPENED, "caught_up", "record"]);
  });

  it("closes with 1000 after caught_up when it settled again and then got a visit_reported entry", async () => {
    const settled = await settledThenRead();
    const { stores, asRead } = settled;
    const visitId = await reopened(settled);

    await stores.runs().cancel(asRead.id, "no longer wanted");
    await stores.runs().report(visitId, { outcome: "failed", error: "overdue" });

    expect(await fedFromTheStart(settled)).toEqual([...UNTIL_REOPENED, "run_settled", "visit_reported", "caught_up", "closed 1000"]);
  });
});

describe("RunFeed, following an open run", () => {
  it("closes with 1000 when run_settled and a late visit_reported arrive in one read", async () => {
    const stores = createMemoryStores();
    const { runId, visitId } = await workStarted({ definitions: stores.definitions(), runs: stores.runs() });
    const { journal, hold } = heldBack(stores.journal());
    const collected = await fedFromTheStart({ stores, asRead: (await stores.runs().get(runId))! }, journal);
    const release = hold();

    await stores.runs().cancel(runId, "no longer wanted");
    await stores.runs().report(visitId, { outcome: "failed", error: "overdue" });
    release();
    await delivered();

    expect(collected).toEqual(["visit_opened", "caught_up", "run_settled", "visit_reported", "closed 1000"]);
  });
});
