import { MAX_EVENT_ATTEMPTS } from "@re-cinq/floor-assembly-lines";
import { expect, it } from "vitest";
import { FIXED_NOW, runScenarios, startItems } from "./assembly-run-store.fixtures.js";
import type { JournalEntry } from "./run-journal.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

const EVERYTHING = 100;

type Harness = StoreHarnessWith<"runs" | "definitions" | "records" | "journal" | "journalFeed">;

async function reviewStarted(harness: Harness, prUrl = "https://github.com/re-cinq/lore/pull/412"): Promise<{ runId: string; visitId: string }> {
  await runScenarios(harness).seedReviewLine();
  const { run } = await harness.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: { ...startItems(), pr_url: { kind: "value", ref: prUrl, by: "start" } } });
  const { visit } = await harness.runs().openVisit(run.id, "review", 1);

  return { runId: run.id, visitId: visit.id };
}

async function entriesOf(harness: Harness, runId: string, after = 0): Promise<JournalEntry[]> {
  const page = await harness.journal().since(runId, after, EVERYTHING);

  return page!.items;
}

async function twoTurnsAppended(harness: Harness, visitId: string): Promise<void> {
  await harness.records().append(visitId, [
    { kind: "turn", body: {}, occurredAt: FIXED_NOW },
    { kind: "turn", body: {}, occurredAt: FIXED_NOW },
  ]);
}

async function dispatchClaimedByWorker(harness: Harness, ids: { runId: string; visitId: string }): Promise<{ id: string }> {
  const dispatch = await harness.events().enqueue({ name: "station_run.dispatch", payload: { visitId: ids.visitId }, runId: ids.runId, tags: ["kind:agent"] });
  await harness.events().claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "worker-1" });

  return dispatch;
}

function told(entries: JournalEntry[]): string[] {
  return entries.map((entry) => `${entry.seq} ${entry.kind}`);
}

describeOnEachStore(
  "the run journal",
  (harness) => {
    it("is null for a run that does not exist", async () => {
      expect(await harness.journal().since("11111111-2222-3333-4444-555555555555", 0, EVERYTHING)).toBeNull();
    });

    it("answers an empty page for a reader past the journal's end", async () => {
      const { runId } = await reviewStarted(harness);

      expect(await harness.journal().since(runId, 5, EVERYTHING)).toEqual({ items: [], nextCursor: null });
    });

    it("answers an empty page and a null cursor for a started run where nothing has happened", async () => {
      await runScenarios(harness).seedReviewLine();
      const { run } = await harness.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });

      expect(await harness.journal().since(run.id, 0, EVERYTHING)).toEqual({ items: [], nextCursor: null });
    });

    it("numbers a run's entries 1, 2, 3 across a visit opening, a record and a report", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.records().append(visitId, [{ kind: "turn", body: { said: "looking" }, occurredAt: FIXED_NOW }]);
      await harness.runs().report(visitId, { outcome: "failed", error: "lint failed" });

      expect(told(await entriesOf(harness, runId)).slice(0, 3)).toEqual(["1 visit_opened", "2 record", "3 visit_reported"]);
    });

    it("ends with the run settling", async () => {
      const { runId } = await reviewStarted(harness);

      await harness.runs().cancel(runId, "no longer wanted");
      const entries = await entriesOf(harness, runId);

      expect(entries.at(-1)).toMatchObject({ kind: "run_settled", run: { outcome: "cancelled", reason: "no longer wanted" } });
    });

    it("tells a cancelled run reopened by hand: settled, reopened, its left-open visit closed, the new one opened", async () => {
      const { runId } = await reviewStarted(harness);

      await harness.runs().cancel(runId, "no longer wanted");
      await harness.runs().openVisitByHand(runId, "review", "ana");

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened", "2 run_settled", "3 run_reopened", "4 visit_reported", "5 visit_opened"]);
    });

    it("carries the reopened run, open again", async () => {
      const { runId } = await reviewStarted(harness);

      await harness.runs().cancel(runId, "no longer wanted");
      await harness.runs().openVisitByHand(runId, "review", "ana");
      const reopened = (await entriesOf(harness, runId)).find((entry) => entry.kind === "run_reopened");

      expect(reopened).toMatchObject({ run: { id: runId, finishedAt: null, outcome: null } });
    });

    it("carries a record whole, with the node it was said at", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.records().append(visitId, [{ kind: "turn", body: { said: "looking" }, occurredAt: FIXED_NOW }]);
      const [, entry] = await entriesOf(harness, runId);

      expect(entry).toMatchObject({ kind: "record", visit: { id: visitId, nodeId: "review", iteration: 1 }, record: { kind: "turn", seq: 1, body: { said: "looking" } } });
    });

    it("tells a visit as it was opened, with no report, though it has one by now", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.runs().report(visitId, { outcome: "failed", error: "lint failed" });
      const [opened] = await entriesOf(harness, runId);

      expect(opened).toMatchObject({ kind: "visit_opened", visit: { id: visitId, report: null } });
    });

    it("tells a visit's report", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.runs().report(visitId, { outcome: "failed", error: "lint failed" });
      const reported = (await entriesOf(harness, runId)).find((entry) => entry.kind === "visit_reported");

      expect(reported).toMatchObject({ visit: { id: visitId, report: { outcome: "failed", error: "lint failed" } } });
    });

    it("tells a visit claimed by worker-1 when worker-1 claims its dispatch", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await dispatchClaimedByWorker(harness, { runId, visitId });

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened", "2 visit_claimed"]);
    });

    it("keeps claimedAt at 00:00 and one visit_claimed entry when worker-1 renews a visit's dispatch at 00:04", async () => {
      const { runId, visitId } = await reviewStarted(harness);
      await dispatchClaimedByWorker(harness, { runId, visitId });
      const heldByWorker = (await harness.events().listByRun(runId)).find((event) => event.claimedBy === "worker-1")!;

      const renewed = await harness.events(() => new Date("2026-01-01T00:04:00Z")).renew(heldByWorker.id, "worker-1");
      const claimedAt = (await harness.events().get(heldByWorker.id))?.claimedAt;

      expect({ renewed, claimedAt, journal: told(await entriesOf(harness, runId)) }).toEqual({ renewed: true, claimedAt: FIXED_NOW, journal: ["1 visit_opened", "2 visit_claimed"] });
    });

    it("tells a visit given up when its claimed dispatch is dead-lettered", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      const dispatch = await dispatchClaimedByWorker(harness, { runId, visitId });
      await harness.events().deadLetter(dispatch.id, "no such station");

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened", "2 visit_claimed", "3 visit_gave_up"]);
    });

    it("journals no visit_gave_up when worker-1 dead-letters at 00:07 a dispatch worker-2 took at 00:06", async () => {
      const { runId, visitId } = await reviewStarted(harness);
      const dispatch = await dispatchClaimedByWorker(harness, { runId, visitId });
      await harness.events(() => new Date("2026-01-01T00:06:00Z")).claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "worker-2" });

      await harness.events(() => new Date("2026-01-01T00:07:00Z")).deadLetter(dispatch.id, "no such station", "worker-1");

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened", "2 visit_claimed", "3 visit_claimed"]);
    });

    it("tells a visit given up when failing its dispatch the last allowed time", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      const dispatch = await dispatchClaimedByWorker(harness, { runId, visitId });
      for (let attempt = 0; attempt < MAX_EVENT_ATTEMPTS; attempt++) await harness.events().fail(dispatch.id, "agent pod crashed");

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened", "2 visit_claimed", "3 visit_gave_up"]);
    });

    it("tells a visit given up only after the last allowed failure of its dispatch, not the one before", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      const dispatch = await dispatchClaimedByWorker(harness, { runId, visitId });
      for (let attempt = 0; attempt < MAX_EVENT_ATTEMPTS - 1; attempt++) await harness.events().fail(dispatch.id, "agent pod crashed");

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened", "2 visit_claimed"]);
    });

    it("journals nothing more for a worker offering kind:shell when the dispatch is tagged kind:agent", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.events().enqueue({ name: "station_run.dispatch", payload: { visitId }, runId, tags: ["kind:agent"] });
      await harness.events().claim({ names: ["station_run.dispatch"], tags: ["kind:shell"], limit: 1, claimedBy: "worker-1" });

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened"]);
    });

    it("journals nothing more when a run's station_run.reported event is dead-lettered", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      const reported = await harness.events().enqueue({ name: "station_run.reported", payload: { visitId }, runId, tags: [] });
      await harness.events().deadLetter(reported.id, "no such station");

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened"]);
    });

    it("journals nothing for dead-lettering the dispatch of a run that does not exist", async () => {
      const missingRunId = "11111111-2222-3333-4444-555555555555";

      const dispatch = await harness.events().enqueue({ name: "station_run.dispatch", payload: { visitId: "66666666-7777-8888-9999-000000000000" }, runId: missingRunId, tags: ["kind:agent"] });
      await harness.events().deadLetter(dispatch.id, "no such station");

      expect(await harness.journalFeed().rowsSince(missingRunId, 0, EVERYTHING)).toEqual([]);
    });

    it("journals nothing for worker-1 claiming the dispatch of a run that does not exist", async () => {
      const missingRunId = "11111111-2222-3333-4444-555555555555";

      await harness.events().enqueue({ name: "station_run.dispatch", payload: { visitId: "66666666-7777-8888-9999-000000000000" }, runId: missingRunId, tags: ["kind:agent"] });
      await harness.events().claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "worker-1" });

      expect(await harness.journalFeed().rowsSince(missingRunId, 0, EVERYTHING)).toEqual([]);
    });

    it("keeps each run's numbering its own", async () => {
      const first = await reviewStarted(harness, "https://github.com/re-cinq/lore/pull/1");
      const second = await reviewStarted(harness, "https://github.com/re-cinq/lore/pull/2");

      await harness.records().append(first.visitId, [{ kind: "log", body: {}, occurredAt: FIXED_NOW }]);

      expect(told(await entriesOf(harness, second.runId))).toEqual(["1 visit_opened"]);
    });

    it("leaves a session record out: where a conversation was saved is the sink's own note", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.records().append(visitId, [{ kind: "session", body: { ref: "sha256-abc" }, occurredAt: FIXED_NOW }]);

      expect(told(await entriesOf(harness, runId))).toEqual(["1 visit_opened"]);
    });

    it("takes a record of a visit nobody opened, and journals nothing for it", async () => {
      const appended = await harness.records().append("11111111-2222-3333-4444-555555555555", [{ kind: "log", body: {}, occurredAt: FIXED_NOW }]);

      expect(appended).toHaveLength(1);
    });

    it("numbers fifty records written through two visits at the same moment 3 to 52, with no gap", async () => {
      const { runId, visitId } = await reviewStarted(harness);
      const again = await harness.runs().openVisit(runId, "review", 1, 1);
      const writes = Array.from({ length: 50 }, (unused, index) => harness.records().append(index % 2 ? visitId : again.visit.id, [{ kind: "turn", body: {}, occurredAt: FIXED_NOW }]));

      await Promise.all(writes);
      const entries = await entriesOf(harness, runId);

      expect(entries.map((entry) => entry.seq)).toEqual(Array.from({ length: 52 }, (unused, index) => index + 1));
    });

    it("reads only what came after seq 2 for a reader that has seen 2", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await twoTurnsAppended(harness, visitId);

      expect(told(await entriesOf(harness, runId, 2))).toEqual(["3 record"]);
    });

    it("says where to read on from when there is more than it was asked for", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await harness.records().append(visitId, [{ kind: "turn", body: {}, occurredAt: FIXED_NOW }]);
      const page = await harness.journal().since(runId, 0, 1);

      expect(page?.nextCursor).toBe(1);
    });

    it("caps a page at the limit, and its next cursor continues with the rest", async () => {
      const { runId, visitId } = await reviewStarted(harness);

      await twoTurnsAppended(harness, visitId);
      const first = await harness.journal().since(runId, 0, 2);
      const rest = await harness.journal().since(runId, first!.nextCursor!, 2);

      expect({ first: told(first!.items), rest: told(rest!.items) }).toEqual({ first: ["1 visit_opened", "2 record"], rest: ["3 record"] });
    });
  },
  { needs: ["runs", "definitions", "records", "journal", "journalFeed"] },
);
