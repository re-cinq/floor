import { describe, expect, it } from "vitest";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const OPENED = "github.pull_request.opened";
const CLOSED = "github.pull_request.closed";
const PR_OPENED = { repository: "github.com/re-cinq/lore", head_ref: "feat", pull_request_url: "https://pr/412", draft: false };
const SUBJECT = { subjectKey: "pr_url:https://pr/412", repo: "github.com/re-cinq/lore" };

const MERGE_LINE: LineBody = {
  entry: "merged",
  exit: "done",
  start: { on: [OPENED], when: { draft: false }, args: { repo: "{repository}@{head_ref}", pr_url: "{pull_request_url}" } },
  args: { repo: { kind: "git" }, pr_url: { kind: "value", subject: true } },
  nodes: [
    { id: "merged", station: "pr-merged", reports: [{ on: CLOSED, when: { merged: true }, outcome: "success" }] },
    { id: "done" },
  ],
  edges: [{ from: "merged", to: "done", on: "success" }],
};

const NOTIFY_LINE: LineBody = {
  entry: "notify",
  exit: "done",
  start: { on: ["internal.run.settled"], when: { outcome: "success" }, args: { settled_run: "{runId}" } },
  args: { settled_run: { kind: "value" } },
  nodes: [{ id: "notify" }, { id: "done" }],
  edges: [{ from: "notify", to: "done", on: "always" }],
};

const TWO_WAITERS_LINE: LineBody = {
  ...MERGE_LINE,
  nodes: [MERGE_LINE.nodes[0]!, { id: "noted", station: "pr-merged", reports: [{ on: CLOSED, outcome: "success" }] }, { id: "done" }],
  edges: [
    { from: "merged", to: "noted", on: "success" },
    { from: "noted", to: "done", on: "success" },
  ],
};

const HUMAN_STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

describeOnEachStore(
  "outside events",
  (harness) => {
    const { events, definitions } = harness;
    const store = () => harness.runs();
    const outside = () => harness.outside();

    async function seed(): Promise<void> {
      await definitions().put("line", "merge", MERGE_LINE);
      await definitions().put("line", "notify", NOTIFY_LINE);
      await definitions().put("station", "pr-merged", HUMAN_STATION);
    }

    async function startedByPullRequest() {
      await seed();
      const started = await outside().startLines({ name: OPENED, payload: PR_OPENED });

      return started.map((result) => result.run);
    }

    async function waitingOnMerge() {
      const [run] = await startedByPullRequest();

      await store().openVisit(run!.id, "merged", 1);

      return run!;
    }

    describe("OutsideEvents.startLines", () => {
      it("starts the line declaring the event, with items rendered from the payload", async () => {
        const runs = await startedByPullRequest();

        expect(runs).toMatchObject([{ lineId: "merge", repo: "github.com/re-cinq/lore", subjectKey: "pr_url:https://pr/412" }]);
      });

      it("joins the open run on a second event for the same subject", async () => {
        await startedByPullRequest();

        const again = await outside().startLines({ name: OPENED, payload: PR_OPENED });

        expect(again.map((result) => result.joined)).toEqual([true]);
      });

      it("starts nothing for a payload its when excludes", async () => {
        await seed();

        expect(await outside().startLines({ name: OPENED, payload: { ...PR_OPENED, draft: true } })).toEqual([]);
      });

      it("starts nothing once a newer version of the line drops the event", async () => {
        await seed();
        await definitions().put("line", "merge", { ...MERGE_LINE, start: undefined });

        expect(await outside().startLines({ name: OPENED, payload: PR_OPENED })).toEqual([]);
      });

      it("refuses, naming the line, when the payload lacks a field the mapping names", async () => {
        await seed();

        await expect(outside().startLines({ name: OPENED, payload: { draft: false } })).rejects.toThrow(/line "merge": a template names/);
      });

      it("starts a line on another line's settling, in that run's repo", async () => {
        await seed();
        const settled = { runId: "r-1", lineId: "merge", repo: "github.com/re-cinq/lore", outcome: "success" };

        const started = await outside().startLines({ name: "internal.run.settled", payload: settled });

        expect(started.map((result) => result.run)).toMatchObject([{ lineId: "notify", repo: "github.com/re-cinq/lore" }]);
      });

      it("never starts a line on the settling of its own run", async () => {
        await seed();
        const settled = { runId: "r-1", lineId: "notify", repo: "github.com/re-cinq/lore", outcome: "success" };

        expect(await outside().startLines({ name: "internal.run.settled", payload: settled })).toEqual([]);
      });
    });

    describe("OutsideEvents.runFor", () => {
      it("finds nothing for a subject no open run holds", async () => {
        await seed();

        expect(await outside().runFor(SUBJECT)).toBeNull();
      });

      it("finds nothing for a subject whose only run is settled", async () => {
        const run = await waitingOnMerge();

        await store().cancel(run.id, "no longer wanted");

        expect(await outside().runFor(SUBJECT)).toBeNull();
      });

      it("finds nothing for a run id that does not exist", async () => {
        expect(await outside().runFor({ runId: "11111111-2222-3333-4444-555555555555" })).toBeNull();
      });

      it("finds the open run holding a subject on a repo", async () => {
        const run = await waitingOnMerge();

        const found = await outside().runFor(SUBJECT);

        expect(found?.id).toBe(run.id);
      });

      it("finds a run on re-cinq/lore for an event that spells it re-cinq/Lore", async () => {
        const run = await waitingOnMerge();

        const found = await outside().runFor({ ...SUBJECT, repo: "github.com/re-cinq/Lore" });

        expect(found?.id).toBe(run.id);
      });
    });

    describe("a repository spelled two ways", () => {
      it("is one repository: a second pull request event joins the run the first one started", async () => {
        await seed();
        const [first] = await outside().startLines({ name: OPENED, payload: PR_OPENED });
        const [second] = await outside().startLines({ name: OPENED, payload: { ...PR_OPENED, repository: "github.com/re-cinq/Lore" } });

        expect({ joined: second!.joined, run: second!.run.id }).toEqual({ joined: true, run: first!.run.id });
      });

      it("is kept lowered on the run, and in the git item it was started with", async () => {
        await seed();
        const [started] = await outside().startLines({ name: OPENED, payload: { ...PR_OPENED, repository: "github.com/re-cinq/Lore", head_ref: "Feat" } });
        const bag = await store().bag(started!.run.id);

        expect({ repo: started!.run.repo, item: bag.repo.ref }).toEqual({ repo: "github.com/re-cinq/lore", item: "github.com/re-cinq/lore@Feat" });
      });

      it("is found by either spelling when runs are listed", async () => {
        await seed();
        const [started] = await outside().startLines({ name: OPENED, payload: PR_OPENED });
        const listed = await store().list({ repo: "github.com/RE-CINQ/lore" }, { limit: 10 });

        expect(listed.items.map((run) => run.id)).toEqual([started!.run.id]);
      });
    });

    describe("OutsideEvents.answer", () => {
      it("writes nothing, and notes nothing on the event, for a run with no open visit at the node", async () => {
        const [run] = await startedByPullRequest();
        const posted = await events().enqueue({ name: CLOSED, payload: { merged: true }, runId: run!.id });

        const reported = await outside().answer(run!, { id: posted.id, name: CLOSED, payload: { merged: true } });
        const unstamped = await events().get(posted.id);

        expect({ reported, payload: unstamped?.payload }).toEqual({ reported: [], payload: { merged: true } });
      });

      it("writes nothing when the payload does not satisfy the node's when", async () => {
        const run = await waitingOnMerge();

        expect(await outside().answer(run, { name: CLOSED, payload: { merged: false } })).toEqual([]);
      });

      it("writes nothing on a redelivery, the visit being already reported", async () => {
        const run = await waitingOnMerge();

        await outside().answer(run, { name: CLOSED, payload: { merged: true } });

        expect(await outside().answer(run, { name: CLOSED, payload: { merged: true } })).toEqual([]);
      });

      it("writes the outcome on the waiting node's open visit", async () => {
        const run = await waitingOnMerge();

        const reported = await outside().answer(run, { name: CLOSED, payload: { merged: true } });

        expect(reported).toMatchObject([{ nodeId: "merged", report: { outcome: "success" }, worker: `event:${CLOSED}` }]);
      });

      it("moves the run on: the walk settles it", async () => {
        const run = await waitingOnMerge();

        await outside().answer(run, { name: CLOSED, payload: { merged: true } });
        const settled = await store().get(run.id);

        expect(settled!.outcome).toBe("success");
      });

      it("stamps the answering event with the visit it answered", async () => {
        const run = await waitingOnMerge();
        const posted = await events().enqueue({ name: CLOSED, payload: { merged: true }, runId: run.id });

        const [answered] = await outside().answer(run, { id: posted.id, name: CLOSED, payload: { merged: true } });
        const stamped = await events().get(posted.id);

        expect(stamped?.payload).toEqual({ merged: true, answeredVisitIds: [answered.id] });
      });

      it("stamps answeredVisitIds before a payload key longer than 16 bytes, in jsonb key order", async () => {
        const run = await waitingOnMerge();
        const payload = { merged: true, aVeryLongPayloadKey: 1 };
        const posted = await events().enqueue({ name: CLOSED, payload, runId: run.id });

        const [answered] = await outside().answer(run, { id: posted.id, name: CLOSED, payload });
        const stamped = await events().get(posted.id);

        expect(JSON.stringify(stamped?.payload)).toBe(
          JSON.stringify({ merged: true, answeredVisitIds: [answered.id], aVeryLongPayloadKey: 1 }),
        );
      });

      it("stamps answeredVisitIds after the stale string when the payload already carries one", async () => {
        const run = await waitingOnMerge();
        const stale = { merged: true, answeredVisitIds: "stale" };
        const { id } = await events().enqueue({ name: CLOSED, payload: stale, runId: run.id });

        const answered = await outside().answer(run, { id, name: CLOSED, payload: stale });
        const stamped = await events().get(id);

        expect(JSON.stringify(stamped?.payload)).toBe(
          `{"merged":true,"answeredVisitIds":["stale","${answered[0]!.id}"]}`,
        );
      });

      it("stamps the answering event with both visits when it answers merged and noted", async () => {
        await seed();
        await definitions().put("line", "merge", TWO_WAITERS_LINE);
        const [started] = await outside().startLines({ name: OPENED, payload: PR_OPENED });
        const run = started!.run;
        await store().openVisit(run.id, "merged", 1);
        await store().openVisit(run.id, "noted", 1);
        const posted = await events().enqueue({ name: CLOSED, payload: { merged: true }, runId: run.id });

        const answered = await outside().answer(run, { id: posted.id, name: CLOSED, payload: { merged: true } });
        const stamped = await events().get(posted.id);

        expect(stamped?.payload).toEqual({ merged: true, answeredVisitIds: answered.map((visit) => visit.id) });
      });
    });
  },
  { needs: ["runs", "definitions", "outside"] },
);
