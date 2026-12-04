import { beforeEach, describe, expect, it } from "vitest";
import { REVIEW_LINE, startItems } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore, fakeRunId } from "./store-harness.fixtures.js";

const CUTOFF = new Date("2026-01-01T00:00:00Z");
const BEFORE_CUTOFF = new Date("2025-12-31T00:00:00Z");
const AFTER_CUTOFF = new Date("2026-01-02T00:00:00Z");
const A_YEAR_BEFORE_CUTOFF = new Date("2025-01-01T00:00:00Z");
const FEED_LIMIT = 1000;
const ONE_MS = 1;

describeOnEachStore("EventStore retention", ({ events: store, runs: runStore, definitions }) => {
  let startedRunEventIds = new Set<string>();

  beforeEach(() => {
    startedRunEventIds = new Set();
  });

  async function runSettledAt(finishedAt: Date | null): Promise<string> {
    await definitions().put("line", "code-review", REVIEW_LINE);
    const runs = runStore(() => finishedAt ?? CUTOFF);
    const { run } = await runs.start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });

    if (finishedAt) {
      await runs.cancel(run.id, "settled for the retention test");
      await store().reapSettledRunEvents(new Date(finishedAt.getTime() + ONE_MS));
    }

    const { items: ownEvents } = await store().feed({ runId: run.id, limit: FEED_LIMIT });
    ownEvents.forEach((event) => startedRunEventIds.add(event.id));

    return run.id;
  }

  async function namesLeft(): Promise<string[]> {
    const { items: allEvents } = await store().feed({ limit: FEED_LIMIT });

    return allEvents.filter((event) => !startedRunEventIds.has(event.id)).map((event) => event.name);
  }

  async function reap(): Promise<number> {
    return store().reapSettledRunEvents(CUTOFF);
  }

  async function settledRunWithTwoEvents(): Promise<string> {
    const runId = await runSettledAt(BEFORE_CUTOFF);
    await store().enqueue({ name: "node.review.start", payload: {}, runId });
    await store().enqueue({ name: "station_run.reported", payload: {}, runId });

    return runId;
  }

  async function enqueueAncient(name: string, runId?: string): Promise<void> {
    await store(() => A_YEAR_BEFORE_CUTOFF).enqueue({ name, payload: {}, runId });
  }

  describe("reapSettledRunEvents", () => {
    it("deletes the events of a run that settled before the cutoff, and counts them", async () => {
      await settledRunWithTwoEvents();

      expect(await reap()).toBe(2);
    });

    it("leaves nothing of a settled run but its internal events", async () => {
      const runId = await runSettledAt(BEFORE_CUTOFF);
      await store().enqueue({ name: "node.review.start", payload: {}, runId });
      await store().enqueue({ name: "internal.run.started", payload: {}, runId });

      await reap();

      expect(await namesLeft()).toEqual(["internal.run.started"]);
    });

    it("keeps an internal.run.settled of a run that settled a year before the cutoff", async () => {
      const runId = await runSettledAt(A_YEAR_BEFORE_CUTOFF);
      await store().enqueue({ name: "internal.run.settled", payload: {}, runId });

      await reap();

      expect(await namesLeft()).toEqual(["internal.run.settled"]);
    });

    it("keeps an internal.cost.missing of a settled run", async () => {
      const runId = await runSettledAt(A_YEAR_BEFORE_CUTOFF);
      await store().enqueue({ name: "internal.cost.missing", payload: {}, runId });

      await reap();

      expect(await namesLeft()).toEqual(["internal.cost.missing"]);
    });

    it("keeps every event of a run that settled after the cutoff, whatever the event's own age", async () => {
      const runId = await runSettledAt(AFTER_CUTOFF);
      await enqueueAncient("node.review.start", runId);

      await reap();

      expect(await namesLeft()).toEqual(["node.review.start"]);
    });

    it("keeps an old event of a run still open", async () => {
      const runId = await runSettledAt(null);
      await enqueueAncient("node.review.start", runId);

      await reap();

      expect(await namesLeft()).toEqual(["node.review.start"]);
    });

    it("keeps an old event that belongs to no run", async () => {
      await enqueueAncient("github.pull_request.opened");

      await reap();

      expect(await namesLeft()).toEqual(["github.pull_request.opened"]);
    });

    it("keeps an event naming a run this database does not hold", async () => {
      await store().enqueue({ name: "node.review.start", payload: {}, runId: fakeRunId() });

      await reap();

      expect(await namesLeft()).toEqual(["node.review.start"]);
    });

    it("deletes only the settled run's events when another run is open", async () => {
      const settled = await runSettledAt(BEFORE_CUTOFF);
      const open = await runSettledAt(null);
      await store().enqueue({ name: "node.a.start", payload: {}, runId: settled });
      await store().enqueue({ name: "node.b.start", payload: {}, runId: open });

      await reap();

      expect(await namesLeft()).toEqual(["node.b.start"]);
    });

    it("counts nothing when there is nothing to delete", async () => {
      expect(await reap()).toBe(0);
    });
  });

  describe("EventStore.reapSettledRunEvents", () => {
    it("counts and deletes the non-internal events of a run that settled before the cutoff", async () => {
      const runId = await settledRunWithTwoEvents();
      await store().enqueue({ name: "internal.run.started", payload: {}, runId });

      const reaped = await store().reapSettledRunEvents(CUTOFF);

      expect({ reaped, left: await namesLeft() }).toEqual({ reaped: 2, left: ["internal.run.started"] });
    });
  });
}, { needs: ["runs", "definitions"] });
