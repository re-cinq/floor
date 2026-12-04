// @vitest-environment jsdom
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { addressKey, finishReviewLoop, openReviewInspector, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App visit Inspector Given tab of a finished review-loop run", () => {
  it("shows draft as 'An edited draft.' on 002-review-1 of the run replayed with the edited draft path", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      const editedDraft = join(workspace, "edited-draft.md");
      writeFileSync(editedDraft, "An edited draft.");
      const inspector = await openReviewInspector();

      await userEvent.click(within(inspector).getByRole("button", { name: "Edit inputs" }));
      const draftField = await within(inspector).findByRole("textbox", { name: "draft" });
      await userEvent.clear(draftField);
      await userEvent.type(draftField, editedDraft);
      await userEvent.click(within(inspector).getByRole("button", { name: "Run again with these inputs" }));
      await waitFor(() => {
        if (addressKey("test") === oldRun) throw new Error("still on the old run");
      });
      const newInspector = await openReviewInspector();

      expect((await within(newInspector).findByText("draft")).closest("div")?.textContent).toEqual("draftAn edited draft.");
    });
  }, 20_000);
});
