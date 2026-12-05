// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { StudioConnection } from "@/socket/studio-connection";
import { closeStudios } from "./app-page.fixtures";
import { answerInInspector, findWaitingReview, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(async () => {
  vi.restoreAllMocks();
  await closeStudios();
});

describe("App Fill from on a waiting review visit", () => {
  it("lists the review round 1 changes_requested answer under Fill from on the waiting 004-review-2", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("changes_requested", { review_feedback: "Shorter." });
      await screen.findByRole("row", { name: /^004-review-2.*waiting/ });
      const inspector = await screen.findByRole("complementary", { name: "Visit 4, review" });

      const options = await within(inspector).findByRole("combobox", { name: "Fill from" });

      expect(within(options).getAllByRole("option").map((option) => option.textContent)).toEqual([expect.stringMatching(/ · review, round 1 · changes_requested$/)]);
    });
  }, 20_000);
});

describe("App Edit the answer on a reported review visit", () => {
  it("lists the review round 2 approved answer under Fill from on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("changes_requested", { review_feedback: "Shorter." });
      await screen.findByRole("row", { name: /^004-review-2.*waiting/ });
      await answerInInspector("approved", {}, "Visit 4, review");
      await screen.findByText("finished");
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      await userEvent.click(within(inspector).getByRole("button", { name: "Edit the answer" }));

      const options = await within(inspector).findByRole("combobox", { name: "Fill from" });
      expect(within(options).getAllByRole("option").map((option) => option.textContent)).toEqual(
        expect.arrayContaining([expect.stringMatching(/ · review, round 2 · approved$/)]),
      );
    });
  }, 20_000);
});

describe("App selecting a reported review visit", () => {
  it("asks for no earlier answers while Edit the answer stays unclicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("changes_requested", { review_feedback: "Shorter." });
      await screen.findByRole("row", { name: /^004-review-2.*waiting/ });
      await answerInInspector("approved", {}, "Visit 4, review");
      await screen.findByText("finished");
      const asked = vi.spyOn(StudioConnection.prototype, "earlierAnswers");

      await openVisitInspector("002-review-1", "Visit 2, review");
      await screen.findByRole("button", { name: "Edit the answer" });

      expect(asked).not.toHaveBeenCalled();
    });
  }, 20_000);
});
