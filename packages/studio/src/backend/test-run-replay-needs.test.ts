import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { replayAnswerAndNewFolders, replayedVisits, settledReviewLoop, withRememberedSetup } from "./test-run-session.fixtures.js";

async function replayFromReview(needs: Record<string, string>) {
  let outcome: Awaited<ReturnType<typeof replayAnswerAndNewFolders>> | undefined;

  await withRememberedSetup(async ({ context, workspace }) => {
    const run = await settledReviewLoop({ context, workspace });

    outcome = await replayAnswerAndNewFolders({ context, workspace, run, visit: "002-review-1", needs });
  });

  return outcome;
}

describe("test.replay with needs", () => {
  it(
    "refuses test.replay from 002-review-1 with the need mood, which review does not declare, and creates no run folder",
    async () => {
      expect(await replayFromReview({ mood: "grumpy" })).toEqual({
        answer: { id: "r1", type: "refused", reason: "review has no need mood: its station reviewer needs draft" },
        newFolders: [],
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 002-review-1 with the draft file /nowhere/draft.md, which is not on disk, and creates no run folder",
    async () => {
      expect(await replayFromReview({ draft: "/nowhere/draft.md" })).toEqual({
        answer: { id: "r1", type: "refused", reason: "draft: the file /nowhere/draft.md is not on disk" },
        newFolders: [],
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 002-review-1 with both an approved answer and the need draft, and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });
        const editedDraft = join(workspace, "edited-draft.md");
        writeFileSync(editedDraft, "An edited draft.");

        expect(
          await replayAnswerAndNewFolders({
            context,
            workspace,
            run,
            visit: "002-review-1",
            answer: { outcome: "approved", produced: {} },
            needs: { draft: editedDraft },
          }),
        ).toEqual({
          answer: { id: "r1", type: "refused", reason: "a replay takes an answer or needs, not both" },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "gives 002-review-1 the file edited-draft.md as its draft when test.replay from 002-review-1 takes needs draft",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });
        const editedDraft = join(workspace, "edited-draft.md");
        writeFileSync(editedDraft, "An edited draft.");
        const { answer: frame } = await replayAnswerAndNewFolders({ context, workspace, run, visit: "002-review-1", needs: { draft: editedDraft } });

        const visits = await replayedVisits(context, frame);

        expect(visits.find(({ id }) => id === "002-review-1")?.needs).toEqual({ draft: editedDraft });
      });
    },
    10_000,
  );

  it(
    "refuses test.replay from 002-review-1 with the draft being an existing folder, as not a file on disk, and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });

        expect(await replayAnswerAndNewFolders({ context, workspace, run, visit: "002-review-1", needs: { draft: workspace } })).toEqual({
          answer: { id: "r1", type: "refused", reason: `draft: the file ${workspace} is not on disk` },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "gives 001-write-1 the value storms as its topic when test.replay from 001-write-1 takes needs topic",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });
        const { answer: frame } = await replayAnswerAndNewFolders({ context, workspace, run, visit: "001-write-1", needs: { topic: "storms" } });

        const visits = await replayedVisits(context, frame);

        expect(visits.find(({ id }) => id === "001-write-1")?.needs).toMatchObject({ topic: "storms" });
      });
    },
    10_000,
  );
});
