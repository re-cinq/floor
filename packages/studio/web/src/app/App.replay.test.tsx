// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { answerInInspector, findWaitingReview, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

function addressKey(key: string): string | null {
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get(key);
}

describe("App visit Inspector of a finished review-loop run", () => {
  it("moves the address to a new test run when Run again from here is clicked on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("approved");
      await screen.findByText("finished");
      const oldRun = addressKey("test");
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));

      await waitFor(() => expect({ replayed: addressKey("test") !== oldRun, test: addressKey("test") }).toEqual({ replayed: true, test: expect.stringMatching(/\S/) }));
    });
  }, 20_000);
});
