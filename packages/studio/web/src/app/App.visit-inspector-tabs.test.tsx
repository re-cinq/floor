// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/fake-agents.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { chooseAnswerInInspector, findRunHeader, findSelectedWaitingReview, findWaitingReview, addressKey, inspectorTab, finishReviewLoop, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

async function openStarted(workspace: string, visitId: string, title: string): Promise<HTMLElement> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  await openVisitInspector(visitId, title);

  return screen.getByRole("complementary", { name: title });
}

describe("App test run visit Inspector, What went in and What came out tabs", () => {
  it("shows no Prompt or Transcript tab on 002-review-1, a person visit with only Given", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "002-review-1", "Visit 2, review");
      const wentIn = await inspectorTab(inspector, "What went in");

      expect({
        tabs: within(within(inspector).getByRole("tablist")).getAllByRole("tab").map((tab) => tab.textContent),
        given: within(wentIn).getByText("A draft about tides.").textContent,
      }).toEqual({ tabs: ["What went in", "What came out"], given: "A draft about tides.\n" });
    });
  }, 20_000);

  it("opens 002-review-1's Inspector on What came out with its answer form while it waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "002-review-1", "Visit 2, review");

      expect({
        selected: within(inspector).getByRole("tab", { name: "What came out" }).getAttribute("aria-selected"),
        answer: within(within(inspector).getByRole("tabpanel", { name: "What came out" })).queryByRole("radiogroup", { name: "Outcome" })?.getAttribute("aria-label"),
      }).toEqual({ selected: "true", answer: "Outcome" });
    });
  }, 20_000);

  it("opens 001-write-1's Inspector on What came out with its outcome success once it reported", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "001-write-1", "Visit 1, write");

      const cameOut = within(inspector).getByRole("tabpanel", { name: "What came out" });

      expect({
        selected: within(inspector).getByRole("tab", { name: "What came out" }).getAttribute("aria-selected"),
        outcome: cameOut.querySelector("[data-outcome]")?.textContent,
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

  it("keeps changes_requested checked and 'Shorter.' typed in review_feedback after What went in and What came out are clicked in turn", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "002-review-1", "Visit 2, review");
      await chooseAnswerInInspector("changes_requested", { review_feedback: "Shorter." });

      await inspectorTab(inspector, "What went in");
      const cameOut = await inspectorTab(inspector, "What came out");

      expect({
        changesRequested: within(cameOut).getByRole("radio", { name: "changes_requested" }),
        feedback: within(cameOut).queryByRole("textbox", { name: "review_feedback" }),
      }).toMatchObject({ changesRequested: { checked: true }, feedback: { value: "Shorter." } });
    });
  }, 20_000);

  it("keeps What came out selected on 002-review-1 when the run is cancelled while it waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const inspector = await openStarted(workspace, "002-review-1", "Visit 2, review");

      await userEvent.click(within(await findRunHeader()).getByRole("button", { name: "Cancel" }));
      await within(await findRunHeader()).findByText("cancelled");

      expect({
        selected: within(inspector).getByRole("tab", { name: "What came out" }).getAttribute("aria-selected"),
        cameOut: within(inspector).getByRole("tabpanel").textContent,
      }).toEqual({ selected: "true", cameOut: expect.stringContaining("This visit has no answer.") });
    });
  }, 20_000);

  it("opens the replayed run's waiting 002-review-1 on What came out with its answer form after What went in was chosen in the old run", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      await openVisitInspector("001-write-1", "Visit 1, write");
      await inspectorTab(screen.getByRole("complementary", { name: "Visit 1, write" }), "What went in");
      await openVisitInspector("002-review-1", "Visit 2, review");

      await userEvent.click(within(screen.getByRole("complementary", { name: "Visit 2, review" })).getByRole("button", { name: "Run again from here" }));
      await waitFor(() => {
        if (addressKey("test") === oldRun) throw new Error("still on the old run");
      });
      const inspector = await findSelectedWaitingReview();

      expect({
        selected: within(inspector).getByRole("tab", { name: "What came out" }).getAttribute("aria-selected"),
        answer: within(inspector).queryByRole("radiogroup", { name: "Outcome" })?.getAttribute("aria-label"),
      }).toEqual({ selected: "true", answer: "Outcome" });
    });
  }, 20_000);
});
