import { describe, expect, it } from "vitest";
import { replayAnswerAndNewFolders, settledReviewLoop, withRememberedSetup } from "./test-run-session.fixtures.js";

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
});
