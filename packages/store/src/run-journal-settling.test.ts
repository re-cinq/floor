import { describe, expect, it } from "vitest";
import { REVIEW_LINE, REVIEW_STATION, REVIEWER_AGENT_DEFINITION, setupStoreFixture, startItems } from "./assembly-run-store.fixtures.js";
import { PgJournalFeed } from "./journal-feed.js";
import type { JournalRow } from "./memory-journal-feed.js";
import { createMemoryStores } from "./memory-stores.js";
import { describeOnPostgres } from "./pg-test-pool.js";
import { RunJournal, type JournalEntry, type RunJournalDeps } from "./run-journal.js";
import { describeOnEachStore, FIXED_NOW, type StoreHarnessWith } from "./store-harness.fixtures.js";

const ONE_HOUR_ON = new Date("2026-01-01T01:00:00Z");
const EVERYTHING = 100;
const CANCELLED_AT_MIDNIGHT = { outcome: "cancelled", reason: "no longer wanted", finishedAt: FIXED_NOW };
const FAILED_AT_ONE = { outcome: "error", reason: "agent pod crashed", finishedAt: ONE_HOUR_ON };
const OPEN = { outcome: null, reason: null, finishedAt: null };

type Harness = StoreHarnessWith<"runs" | "definitions" | "journal">;

async function cancelledRun(harness: Harness): Promise<string> {
  await harness.definitions().put("line", "code-review", REVIEW_LINE);
  await harness.definitions().put("station", "review", REVIEW_STATION);
  await harness.definitions().put("agent_definition", "reviewer", REVIEWER_AGENT_DEFINITION);
  const { run } = await harness.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });
  await harness.runs().openVisit(run.id, "review", 1);
  await harness.runs().cancel(run.id, "no longer wanted");

  return run.id;
}

async function failedAgainAtOne(harness: Harness, runId: string): Promise<void> {
  await harness.runs().openVisitByHand(runId, "review", "ana");
  await harness.runs(() => ONE_HOUR_ON).fail(runId, "agent pod crashed");
}

async function entriesOfKind(harness: Harness, runId: string, kind: JournalEntry["kind"]): Promise<JournalEntry[]> {
  const page = await harness.journal().since(runId, 0, EVERYTHING);

  return page!.items.filter((entry) => entry.kind === kind);
}

describeOnEachStore(
  "a settling in the run journal",
  (harness) => {
    it("replays cancelled, no longer wanted, at 00:00 once a start by hand has reopened the run", async () => {
      const runId = await cancelledRun(harness);

      await harness.runs().openVisitByHand(runId, "review", "ana");

      expect(await entriesOfKind(harness, runId, "run_settled")).toMatchObject([{ run: CANCELLED_AT_MIDNIGHT }]);
    });

    it("replays cancelled at 00:00 and then error at 01:00 for a run settled twice", async () => {
      const runId = await cancelledRun(harness);

      await failedAgainAtOne(harness, runId);

      expect(await entriesOfKind(harness, runId, "run_settled")).toMatchObject([{ run: CANCELLED_AT_MIDNIGHT }, { run: FAILED_AT_ONE }]);
    });

    it("replays run_reopened with no outcome, reason or finishing time after the run settled again", async () => {
      const runId = await cancelledRun(harness);

      await failedAgainAtOne(harness, runId);

      expect(await entriesOfKind(harness, runId, "run_reopened")).toMatchObject([{ run: OPEN }]);
    });

    it("replays the whole run_settled entry as it was read when the run settled", async () => {
      const runId = await cancelledRun(harness);
      const asSettled = await entriesOfKind(harness, runId, "run_settled");

      await failedAgainAtOne(harness, runId);
      const [replayed] = await entriesOfKind(harness, runId, "run_settled");

      expect([replayed]).toEqual(asSettled);
    });
  },
  { needs: ["runs", "definitions", "journal"] },
);

async function settledEntries(deps: RunJournalDeps, runId: string): Promise<JournalEntry[]> {
  const page = await new RunJournal(deps).since(runId, 0, EVERYTHING);

  return page!.items.filter((entry) => entry.kind === "run_settled");
}

function beforeSettlingsWereKept({ seq, kind, visitId, recordKind, recordSeq, enteredAt }: JournalRow): JournalRow {
  return { seq, kind, visitId, recordKind, recordSeq, enteredAt };
}

describe("a run_settled row an older floor entered, in memory", () => {
  it("reads the run as it is now, cancelled at 00:00", async () => {
    const stores = createMemoryStores({ now: () => FIXED_NOW });
    await stores.definitions().put("line", "code-review", REVIEW_LINE);
    const { run } = await stores.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });
    await stores.runs().cancel(run.id, "no longer wanted");
    const { rowsByRun } = stores.state.journal;
    rowsByRun[run.id] = rowsByRun[run.id].map(beforeSettlingsWereKept);

    const page = await stores.journal().since(run.id, 0, EVERYTHING);

    expect(page!.items).toMatchObject([{ kind: "run_settled", run: CANCELLED_AT_MIDNIGHT }]);
  });
});

const { pool, store, seedReviewLine } = setupStoreFixture();

describeOnPostgres("a run_settled row an older floor entered, on postgres", () => {
  it("reads the run as it is now, cancelled at 00:00", async () => {
    await seedReviewLine();
    const { run } = await store().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });
    await store().cancel(run.id, "no longer wanted");
    await pool().query("delete from run_feed where run_id = $1", [run.id]);
    await pool().query("insert into run_feed (run_id, seq, kind) values ($1, 1, 'run_settled')", [run.id]);

    const entries = await settledEntries({ runs: store(), feed: new PgJournalFeed(pool()) }, run.id);

    expect(entries).toMatchObject([{ seq: 1, run: CANCELLED_AT_MIDNIGHT }]);
  });
});
