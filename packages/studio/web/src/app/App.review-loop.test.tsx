// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { WRITES_ITS_PROMPT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios, floorOf, openPage, type OpenedPage } from "./app-page.fixtures";
import { addressKey, answerInInspector, bagFileOf, findWaitingReview, openVisitInspector, startReviewLoop } from "./test-run-page.fixtures";

afterEach(closeStudios);

const EXAMPLE_FOLDER = resolve(__dirname, "../../../../../examples/cookbook/review-loop");
const REASON = "Cut the second paragraph; it repeats the first.";
const TWENTY_SECONDS = 20_000;

describe("App review-loop cookbook example, tested locally", () => {
  it("finishes with the first draft kept and 002-review-1 approved when approved is clicked", async () => {
    await withExampleRun(async (workspace, studio) => {
      await findWaitingReview();

      await answerInInspector("approved");

      const status = (await screen.findByText("finished")).textContent;
      expect({
        status,
        draft: (await bagFileOf(studio, addressKey("test") ?? "", "draft")).length > 0,
        review: await screen.findByRole("row", { name: /^002-review-1.*approved/ }).then((row) => row.textContent),
      }).toEqual({ status: "finished", draft: true, review: expect.stringContaining("approved") });
    });
  }, TWENTY_SECONDS);

  it("hands the reason to 003-write-2 and keeps the first draft when changes_requested is sent with a reason", async () => {
    await withExampleRun(async (workspace, studio) => {
      await findWaitingReview();
      const run = addressKey("test") ?? "";
      const firstDraft = await bagFileOf(studio, run, "draft");
      await requestChangesThenApprove();

      const { bag } = (await floorOf(studio).runs.get(run))!;
      expect({
        feedback: bag.review_feedback.ref,
        secondDraftHasReason: (await bagFileOf(studio, run, "draft")).includes(REASON),
        firstDraftHasReason: firstDraft.includes(REASON),
      }).toEqual({ feedback: REASON, secondDraftHasReason: true, firstDraftHasReason: false });
    });
  }, TWENTY_SECONDS);
});

async function requestChangesThenApprove(): Promise<void> {
  await answerInInspector("changes_requested", { review_feedback: REASON });
  await screen.findByRole("row", { name: /004-review-2.*waiting/ });
  await openVisitInspector("004-review-2", "Visit 4, review");
  await answerInInspector("approved", {}, "Visit 4, review");
  await screen.findByText("finished");
}

async function withExampleRun(body: (workspace: string, studio: OpenedPage["studio"]) => Promise<void>): Promise<void> {
  const { scratch, runEnv } = fakeClaudeScratch("floor-test-review-loop-", WRITES_ITS_PROMPT);

  try {
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);
    const { studio } = await openPage(exampleFiles(), { hash: "&line=review-loop", runEnv, openFolder: () => undefined });
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    await startReviewLoop(workspace);
    await body(workspace, studio);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function exampleFiles(): { path: string; text: string }[] {
  return ["assembly-line.yaml", "agents/draft-writer.md"].map((file) => ({
    path: `review-loop/${file}`,
    text: readFileSync(join(EXAMPLE_FOLDER, file), "utf8"),
  }));
}
