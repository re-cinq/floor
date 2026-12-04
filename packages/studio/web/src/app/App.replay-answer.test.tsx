// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { addressKey, cellsOf, finishReviewLoop, openReviewInspector, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App visit Inspector of a finished review-loop run", () => {
  it("shows 002-review-1 changes_requested and 003-write-2 in the run replayed with changes_requested and 'Shorter.' as review_feedback", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      const inspector = await openReviewInspector();

      await userEvent.click(within(inspector).getByRole("button", { name: "Edit the answer" }));
      await userEvent.click(await within(inspector).findByRole("radio", { name: "changes_requested" }));
      await userEvent.type(await within(inspector).findByRole("textbox", { name: "review_feedback" }), "Shorter.");
      await userEvent.click(within(inspector).getByRole("button", { name: "Replay with changes_requested" }));
      await waitFor(() => {
        if (addressKey("test") === oldRun) throw new Error("still on the old run");
      });

      expect({
        review: cellsOf(await screen.findByRole("row", { name: /^002-review-1.*changes_requested/ })).slice(0, 3),
        write: cellsOf(await screen.findByRole("row", { name: /^003-write-2/ })).slice(0, 2),
        nextReview: cellsOf(await screen.findByRole("row", { name: /^004-review-2.*waiting/ })).slice(0, 3),
      }).toEqual({
        review: ["002-review-1", "review", "changes_requested"],
        write: ["003-write-2", "write"],
        nextReview: ["004-review-2", "review", "waiting"],
      });
    });
  }, 20_000);
});
