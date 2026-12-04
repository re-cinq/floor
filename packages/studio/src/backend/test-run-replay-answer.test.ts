import { describe, expect, it } from "vitest";
import { replayAnswerAndNewFolders, settledReviewLoop, withRememberedSetup } from "./test-run-session.fixtures.js";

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
});
