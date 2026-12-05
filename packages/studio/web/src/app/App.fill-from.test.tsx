// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { answerInInspector, findWaitingReview, inspectorTab, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App answer form Fill from", () => {
  it("offers no Fill from on 002-review-1 of a fresh run, where review reported nothing before", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });
      const cameOut = await inspectorTab(inspector, "What came out");
      await within(cameOut).findByRole("radio", { name: "changes_requested" });

      expect(within(cameOut).queryByRole("combobox", { name: "Fill from" })).toBeNull();
    });
  }, 20_000);

  it("fills changes_requested and 'tighten the intro' on 004-review-2 from the changes_requested answer of 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("changes_requested", { review_feedback: "tighten the intro" });
      await screen.findByRole("row", { name: /^004-review-2.*waiting/ });
      const inspector = await screen.findByRole("complementary", { name: "Visit 4, review" });
      const cameOut = await inspectorTab(inspector, "What came out");
      const fillFrom = await within(cameOut).findByRole("combobox", { name: "Fill from" });

      await userEvent.selectOptions(fillFrom, within(fillFrom).getByRole("option", { name: /^.+ · review, round 1 · changes_requested$/ }));
      await userEvent.click(within(cameOut).getByRole("button", { name: "Fill" }));

      expect({
        outcome: within(cameOut).getByRole<HTMLInputElement>("radio", { name: "changes_requested" }).checked,
        feedback: within(cameOut).getByRole<HTMLTextAreaElement>("textbox", { name: "review_feedback" }).value,
      }).toEqual({ outcome: true, feedback: "tighten the intro" });
    });
  }, 30_000);
});
