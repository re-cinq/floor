// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test run waiting visit", () => {
  it("opens the Inspector on 002-review-1 by itself when the run waits on it", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      expect(await screen.findByRole("complementary", { name: "Visit 2, review" })).toBeTruthy();
    });
  }, 20_000);

  it("keeps 001-write-1 selected when 004-review-2 starts waiting", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      await screen.findByRole("complementary", { name: "Visit 1, write" });
      await userEvent.type(await screen.findByRole("textbox", { name: "review_feedback" }), "tighter");
      await userEvent.click(await screen.findByRole("button", { name: "changes_requested" }));
      await screen.findByRole("row", { name: /004-review-2.*waiting/ });
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(screen.getByRole("complementary", { name: /^Visit / }).getAttribute("aria-label")).toBe("Visit 1, write");
    });
  }, 20_000);

  it("reports changes_requested from 002-review-1's Inspector and the walk reaches 004-review-2", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });
      await userEvent.click(await within(inspector).findByRole("radio", { name: /changes_requested/ }));
      await userEvent.type(within(inspector).getByRole("textbox", { name: "review_feedback" }), "tighter");
      await userEvent.click(within(inspector).getByRole("button", { name: "Report changes_requested" }));

      expect(await screen.findByRole("row", { name: /004-review-2.*waiting/ })).toBeTruthy();
    });
  }, 20_000);

  it("leaves the Inspector closed after Close while 002-review-1 still waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });
      await userEvent.click(within(inspector).getByRole("button", { name: "Close" }));
      await screen.findByRole("row", { name: /^002-review-1/ });
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(screen.queryByRole("complementary", { name: /^Visit / })).toBeNull();
    });
  }, 20_000);
});
