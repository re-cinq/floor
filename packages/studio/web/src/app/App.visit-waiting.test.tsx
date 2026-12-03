// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { startServiceLine, withScratchWorkspace as withServiceWorkspace } from "./service-run-page.fixtures";
import { answerInInspector, cellsOf, findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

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
      await screen.findByRole("complementary", { name: "Visit 2, review" });
      await answerInInspector("changes_requested", { review_feedback: "tighter" });
      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));
      await screen.findByRole("complementary", { name: "Visit 1, write" });
      await screen.findByRole("row", { name: /004-review-2.*waiting/ });
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(screen.getByRole("complementary", { name: /^Visit / }).getAttribute("aria-label")).toBe("Visit 1, write");
    });
  }, 20_000);

  it("moves the Inspector to 004-review-2 after 002-review-1 is answered from it", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await screen.findByRole("complementary", { name: "Visit 2, review" });
      await answerInInspector("changes_requested", { review_feedback: "tighter" });

      expect(await screen.findByRole("complementary", { name: "Visit 4, review" })).toBeTruthy();
    });
  }, 20_000);

  it("reports changes_requested from 002-review-1's Inspector and the walk reaches 004-review-2", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("changes_requested", { review_feedback: "tighter" });

      expect(await screen.findByRole("row", { name: /004-review-2.*waiting/ })).toBeTruthy();
    });
  }, 20_000);

  it("puts the visits table before the test floor panel while 001-build-1 waits", async () => {
    await withServiceWorkspace(async (workspace) => {
      await startServiceLine(workspace);
      const visitRow = await screen.findByRole("row", { name: /^001-build-1/ });
      const panel = await screen.findByRole("region", { name: "Test floor" });

      expect(Boolean(panel.compareDocumentPosition(visitRow) & Node.DOCUMENT_POSITION_PRECEDING)).toBe(true);
    });
  }, 20_000);

  it("marks only 002-review-1 as the current step while the run waits on it", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await screen.findByRole("row", { name: /^002-review-1/ });

      const currentRows = screen.getAllByRole("row").filter((row) => row.getAttribute("aria-current") === "step");

      expect(currentRows.map((row) => cellsOf(row)[0])).toEqual(["002-review-1"]);
    });
  }, 20_000);

  it("marks no row as the current step once the run is finished", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("approved");
      await screen.findByText("finished");

      const currentRows = screen.getAllByRole("row").filter((row) => row.getAttribute("aria-current") === "step");

      expect(currentRows).toEqual([]);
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
