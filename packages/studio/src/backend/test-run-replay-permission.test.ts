import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { readRunSummary } from "./test-run-timeline.js";
import { replayedReviewLoop, settledReviewLoop, withRememberedSetup } from "./test-run-session.fixtures.js";

describe("test.replay permission", () => {
  it(
    "refuses test.replay sent without a permission, with a reason naming 'at permission', and creates no run folder",
    async () => {
      await withRememberedSetup(async ({ context, workspace }) => {
        const run = await settledReviewLoop({ context, workspace });
        const foldersBefore = readdirSync(workspace);

        const answer = await answerFrame(JSON.stringify({ id: "r1", type: "test.replay", run, visit: "002-review-1" }), context);

        expect({ answer, newFolders: readdirSync(workspace).filter((name) => !foldersBefore.includes(name)) }).toEqual({
          answer: { id: "r1", type: "refused", reason: expect.stringContaining("at permission") },
          newFolders: [],
        });
      });
    },
    10_000,
  );

  it(
    "records permission bypass in the new run's run.json when replaying with permission bypass",
    async () => {
      await withRememberedSetup(async (setup) => {
        const { folder } = await replayedReviewLoop(setup, "002-review-1", "bypass");

        expect((await readRunSummary(folder)).permission).toBe("bypass");
      });
    },
    10_000,
  );
});
