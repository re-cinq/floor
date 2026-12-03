// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { findWaitingReview, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test run visit selection", () => {
  it("marks the 001-write-1 row selected and puts visit=001-write-1 in the address when clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const row = await screen.findByRole("row", { name: /^001-write-1/ });
      await userEvent.click(within(row).getByText("001-write-1"));

      expect({
        selected: row.getAttribute("aria-selected"),
        visit: new URLSearchParams(window.location.hash.replace(/^#/, "")).get("visit"),
      }).toEqual({ selected: "true", visit: "001-write-1" });
    });
  }, 20_000);

  it("opens Visit 2, review with the draft need and its text A draft about tides. when the 002-review-1 row is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();

      const row = await screen.findByRole("row", { name: /^002-review-1/ });
      await userEvent.click(within(row).getByText("002-review-1"));

      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      expect({
        need: within(inspector).getByText("draft").textContent,
        text: within(inspector).getByText("A draft about tides.").textContent,
      }).toEqual({ need: "draft", text: "A draft about tides.\n" });
    });
  }, 20_000);
});
