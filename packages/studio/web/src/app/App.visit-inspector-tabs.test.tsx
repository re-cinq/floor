// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { findWaitingReview, inspectorTab, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function openStarted(workspace: string, visitId: string, title: string): Promise<HTMLElement> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  await openVisitInspector(visitId, title);

  return screen.getByRole("complementary", { name: title });
}

describe("App test run visit Inspector, What went in and What came out tabs", () => {
  it("shows no Given, Prompt or Transcript tabs in 002-review-1's What went in, a person visit with only Given", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const wentIn = await inspectorTab(await openStarted(workspace, "002-review-1", "Visit 2, review"), "What went in");

      expect({ tabs: within(wentIn).queryAllByRole("tab"), given: within(wentIn).getByText("A draft about tides.").textContent }).toEqual({ tabs: [], given: "A draft about tides.\n" });
    });
  }, 20_000);

  it("opens 002-review-1's Inspector on What came out with its answer form while it waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "002-review-1", "Visit 2, review");

      expect({
        selected: within(inspector).getByRole("tab", { name: "What came out" }).getAttribute("aria-selected"),
        answer: within(within(inspector).getByRole("tabpanel", { name: "What came out" })).queryByRole("radiogroup", { name: "Your answer" })?.getAttribute("aria-label"),
      }).toEqual({ selected: "true", answer: "Your answer" });
    });
  }, 20_000);

  it("opens 001-write-1's Inspector on What came out with its outcome success once it reported", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "001-write-1", "Visit 1, write");

      expect({
        selected: within(inspector).getByRole("tab", { name: "What came out" }).getAttribute("aria-selected"),
        outcome: within(within(inspector).getByRole("tabpanel", { name: "What came out" })).queryByText(/^success/)?.textContent,
      }).toEqual({ selected: "true", outcome: "success \u00b7 The draft is written to draft.md." });
    });
  }, 20_000);

  it("keeps What went in chosen when visit 2 is selected after choosing it on visit 1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const visitOne = await openStarted(workspace, "001-write-1", "Visit 1, write");
      await inspectorTab(visitOne, "What went in");
      await openVisitInspector("002-review-1", "Visit 2, review");
      const visitTwo = screen.getByRole("complementary", { name: "Visit 2, review" });

      expect(within(visitTwo).getByRole("tab", { name: "What went in" }).getAttribute("aria-selected")).toEqual("true");
    });
  }, 20_000);
});
