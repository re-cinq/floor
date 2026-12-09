// @vitest-environment jsdom
import { join } from "node:path";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { collectionOnDisk, fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { addressKey, finishReviewLoop, findRunHeader, inspectorTab, findWaitingReview, openReviewInspector, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App visit Inspector Given tab of a finished review-loop run", () => {
  it("shows draft as 'An edited draft.' on 002-review-1 of the run replayed with the edited draft path", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      const editedDraft = join(workspace, "edited-draft.md");
      writeFileSync(editedDraft, "An edited draft.");
      const inspector = await openReviewInspector();

      await userEvent.click(within(await inspectorTab(inspector, "What went in")).getByRole("button", { name: "Edit inputs" }));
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

  it("shows the draft textbox holding 001-write-1's draft output path when Edit inputs is clicked on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm();

      expect(within(inspector).getByRole("textbox", { name: "draft" })).toMatchObject({
        value: expect.stringMatching(new RegExp(`^${workspace}/review-loop-.*/visits/001-write-1/outputs/draft\\.md$`)),
      });
    });
  }, 20_000);

  it("brings back the Edit inputs button and no Run again button when Cancel is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm();

      await userEvent.click(within(inspector).getByRole("button", { name: "Cancel" }));

      expect({
        edit: await within(await inspectorTab(inspector, "What went in")).findAllByRole("button", { name: "Edit inputs" }),
        draftField: within(inspector).queryAllByRole("textbox", { name: "draft" }),
        runAgain: within(inspector).queryAllByRole("button", { name: "Run again with these inputs" }),
      }).toEqual({ edit: [expect.anything()], draftField: [], runAgain: [] });
    });
  }, 20_000);

  it("offers no Edit inputs on 002-review-1 when the run is cancelled while it waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await within(await findRunHeader()).findByText("cancelled");
      const inspector = await openReviewInspector();

      expect(within(await inspectorTab(inspector, "What went in")).queryAllByRole("button", { name: "Edit inputs" })).toEqual([]);
    });
  }, 20_000);

  it("shows the refusal in an alert and keeps the address on the old run when draft is /nowhere/draft.md", async () => {
    const { scratch, runEnv } = fakeClaudeScratch("floor-test-page-", WRITES_DRAFT);
    const dir = collectionOnDisk(REVIEW_LOOP_COLLECTION);
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);

    try {
      await openPage([], { dir, hash: "&line=review-loop&test=new", runEnv });
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      const inspector = await openEditForm();
      const draftField = within(inspector).getByRole("textbox", { name: "draft" });
      await userEvent.clear(draftField);
      await userEvent.type(draftField, "/nowhere/draft.md");

      await userEvent.click(within(inspector).getByRole("button", { name: "Run again with these inputs" }));

      expect({ alert: (await screen.findByRole("alert")).textContent, test: addressKey("test") }).toEqual({
        alert: expect.stringContaining("draft: the file /nowhere/draft.md is not on disk"),
        test: oldRun,
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 20_000);

  it("shows a topic textbox holding tides and no Browse for topic button when Edit inputs is clicked on 001-write-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("001-write-1", "Visit 1, write");

      expect({
        topic: within(inspector).getByRole("textbox", { name: "topic" }),
        browse: within(inspector).queryAllByRole("button", { name: "Browse for topic" }),
      }).toMatchObject({ topic: { value: "tides" }, browse: [] });
    });
  }, 20_000);

  it("marks topic edited and shows was: tides when tides is changed to storms on 001-write-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("001-write-1", "Visit 1, write");
      const topicField = within(inspector).getByRole("textbox", { name: "topic" });

      await userEvent.clear(topicField);
      await userEvent.type(topicField, "storms");

      expect({
        edited: within(inspector).getByText("edited").textContent,
        was: within(inspector).getByText("was: tides").textContent,
      }).toEqual({ edited: "edited", was: "was: tides" });
    });
  }, 20_000);

  it("marks nothing edited when topic is changed to storms and then back to tides on 001-write-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("001-write-1", "Visit 1, write");
      const topicField = within(inspector).getByRole("textbox", { name: "topic" });

      await userEvent.clear(topicField);
      await userEvent.type(topicField, "storms");
      await userEvent.clear(topicField);
      await userEvent.type(topicField, "tides");

      expect(within(inspector).queryAllByText("edited")).toEqual([]);
    });
  }, 20_000);

  it("moves the address to a new run when Run again with these inputs is clicked with nothing changed", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      const inspector = await openEditForm();

      await userEvent.click(within(inspector).getByRole("button", { name: "Run again with these inputs" }));

      await waitFor(() => expect(addressKey("test")).not.toEqual(oldRun));
    });
  }, 20_000);

  it("offers a Browse for draft button when Edit inputs is clicked on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm();

      expect(within(inspector).getAllByRole("button", { name: "Browse for draft" })).toHaveLength(1);
    });
  }, 20_000);

  it("offers no Edit inputs on 001-write-1 while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await openVisitInspector("001-write-1", "Visit 1, write");
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      expect(within(await inspectorTab(inspector, "What went in")).queryAllByRole("button", { name: "Edit inputs" })).toEqual([]);
    });
  }, 20_000);
});

async function openEditForm(visitId = "002-review-1", inspectorName = "Visit 2, review"): Promise<HTMLElement> {
  await openVisitInspector(visitId, inspectorName);
  const inspector = await screen.findByRole("complementary", { name: inspectorName });
  await userEvent.click(within(await inspectorTab(inspector, "What went in")).getByRole("button", { name: "Edit inputs" }));

  return inspector;
}
