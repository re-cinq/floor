import { describe, expect, it } from "vitest";
import { allRunsIdle, replayAnswerAndNewFolders, settledReviewLoop, startedRunOf, withRememberedSetup } from "./test-run-session.fixtures.js";

describe("test.replay with an answer", () => {
  it(
    "refuses test.replay from 002-review-1 with the answer outcome shipped, which review does not declare, and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });

        expect(await replayAnswerAndNewFolders({ context, workspace, run, visit: "002-review-1", answer: { outcome: "shipped", produced: {} } })).toEqual({
          answer: { id: "r1", type: "refused", reason: "review cannot report shipped: its station reviewer has the outcomes approved, changes_requested" },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 001-write-1 with draft picked from /nowhere/draft.md, which is not on disk, and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });
        const answer = { outcome: "success", produced: {}, files: { draft: { picked: "/nowhere/draft.md" } } };

        expect(await replayAnswerAndNewFolders({ context, workspace, run, visit: "001-write-1", answer })).toEqual({
          answer: { id: "r1", type: "refused", reason: "draft: the picked file /nowhere/draft.md is not on disk" },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "walks on to 003-write-2 and waits at 004-review-2 when test.replay from 002-review-1 answers changes_requested with review_feedback 'Shorter.'",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });
        const answer = { outcome: "changes_requested", produced: { review_feedback: "Shorter." } };
        const { answer: frame } = await replayAnswerAndNewFolders({ context, workspace, run, visit: "002-review-1", answer });

        await allRunsIdle(context);

        const { testRuns } = context;
        const { run: replayedRun } = startedRunOf(frame);
        const { visits } = testRuns.get(replayedRun)?.state() ?? { visits: [] };

        expect(visits.map(({ id, report }) => ({ id, outcome: report?.outcome ?? null }))).toEqual([
          { id: "001-write-1", outcome: "success" },
          { id: "002-review-1", outcome: "changes_requested" },
          { id: "003-write-2", outcome: "success" },
          { id: "004-review-2", outcome: null },
        ]);
      });
    },
    10_000,
  );
});
