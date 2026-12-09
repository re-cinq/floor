// @vitest-environment jsdom
import { join } from "node:path";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { collectionOnDisk, fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { addressKey, answerInInspector, cellsOf, finishReviewLoop, findRunHeader, findWaitingReview, openReviewInspector, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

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

  it("shows the changes_requested radio checked and 'Shorter.' in review_feedback when Edit the answer is clicked on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishWithFeedback(workspace);
      const inspector = await openEditForm("002-review-1", "Visit 2, review");

      expect({
        changesRequested: await within(inspector).findByRole("radio", { name: "changes_requested", checked: true }),
        feedback: within(inspector).getByRole("textbox", { name: "review_feedback" }),
      }).toMatchObject({ changesRequested: { checked: true }, feedback: { value: "Shorter." } });
    });
  }, 20_000);

  it("marks review_feedback edited and shows was: Shorter. when it is changed to 'Much shorter.' in the Edit the answer form", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishWithFeedback(workspace);
      const inspector = await openEditForm("002-review-1", "Visit 2, review");
      const feedback = await within(inspector).findByRole("textbox", { name: "review_feedback" });

      await userEvent.clear(feedback);
      await userEvent.type(feedback, "Much shorter.");

      expect({ edited: within(inspector).getByText("edited").textContent, was: within(inspector).getByText("was: Shorter.").textContent }).toEqual({
        edited: "edited",
        was: "was: Shorter.",
      });
    });
  }, 20_000);

  it("marks the outcome edited and shows was: changes_requested when approved is chosen in the Edit the answer form", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishWithFeedback(workspace);
      const inspector = await openEditForm("002-review-1", "Visit 2, review");

      await userEvent.click(await within(inspector).findByRole("radio", { name: "approved" }));

      expect({ edited: within(inspector).getByText("edited").textContent, was: within(inspector).getByText("was: changes_requested").textContent }).toEqual({
        edited: "edited",
        was: "was: changes_requested",
      });
    });
  }, 20_000);

  it("marks nothing edited when approved is chosen and then changes_requested again on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishWithFeedback(workspace);
      const inspector = await openEditForm("002-review-1", "Visit 2, review");

      await userEvent.click(await within(inspector).findByRole("radio", { name: "approved" }));
      await userEvent.click(await within(inspector).findByRole("radio", { name: "changes_requested" }));

      expect(within(inspector).queryAllByText("edited")).toEqual([]);
    });
  }, 20_000);

  it("brings back the Edit the answer button and no Replay with button when Cancel is clicked", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("002-review-1", "Visit 2, review");

      await userEvent.click(within(inspector).getByRole("button", { name: "Cancel" }));

      expect({
        edit: await within(inspector).findAllByRole("button", { name: "Edit the answer" }),
        replay: within(inspector).queryAllByRole("button", { name: /^Replay with/ }),
      }).toEqual({ edit: [expect.anything()], replay: [] });
    });
  }, 20_000);

  it("offers no Edit the answer button on 001-write-1 while 002-review-1 waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await openVisitInspector("001-write-1", "Visit 1, write");
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      expect(within(inspector).queryAllByRole("button", { name: "Edit the answer" })).toEqual([]);
    });
  }, 20_000);

  it("offers Run again from here and no Edit the answer on 002-review-1 when the run is cancelled while it waits", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await within(await findRunHeader()).findByText("cancelled");
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      expect({
        runAgain: within(inspector).queryAllByRole("button", { name: "Run again from here" }).length,
        editAnswer: within(inspector).queryAllByRole("button", { name: "Edit the answer" }).length,
      }).toEqual({ runAgain: 1, editAnswer: 0 });
    });
  }, 20_000);

  it("shows the refusal in an alert and keeps the address on the old run when the line on disk no longer sends 001-write-1's success to review", async () => {
    const { scratch, runEnv } = fakeClaudeScratch("floor-test-page-", WRITES_DRAFT);
    const dir = collectionOnDisk(REVIEW_LOOP_COLLECTION);
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);

    try {
      await openPage([], { dir, hash: "&line=review-loop&test=new", runEnv });
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test");
      const lineFile = join(dir, "review-loop", "assembly-line.yaml");
      writeFileSync(lineFile, readFileSync(lineFile, "utf8").replace("to: review\n      on: success", "to: abandoned\n      on: success"));
      const inspector = await openEditForm("002-review-1", "Visit 2, review");

      await userEvent.click(within(inspector).getByRole("button", { name: "Replay with approved" }));

      expect({ alert: (await screen.findByRole("alert")).textContent, test: addressKey("test") }).toEqual({
        alert: expect.stringContaining("the line on disk no longer sends 001-write-1's success to review"),
        test: oldRun,
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 20_000);

  it("prefills the draft file field with the old run's draft path when Edit the answer is clicked on 001-write-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("001-write-1", "Visit 1, write");

      expect(within(inspector).getByRole("textbox", { name: "draft path" })).toMatchObject({
        value: expect.stringMatching(/visits\/001-write-1\/outputs\/draft\.md$/),
      });
    });
  }, 20_000);

  it("marks the draft file edited and shows was: the old draft path when another path is typed on 001-write-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("001-write-1", "Visit 1, write");
      const draft = within(inspector).getByRole("textbox", { name: "draft path" });
      const oldDraftPath = (draft as HTMLInputElement).value;

      await userEvent.clear(draft);
      await userEvent.type(draft, join(workspace, "other.md"));

      expect({ edited: within(inspector).getByText("edited").textContent, was: within(inspector).getByText(`was: ${oldDraftPath}`).textContent }).toEqual({
        edited: "edited",
        was: `was: ${oldDraftPath}`,
      });
    });
  }, 20_000);

  it("shows was: empty under draft when text is pasted into it on 001-write-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const inspector = await openEditForm("001-write-1", "Visit 1, write");

      await userEvent.click(within(inspector).getByRole("radio", { name: "Paste text" }));
      await userEvent.type(within(inspector).getByRole("textbox", { name: "draft" }), "A pasted draft.");

      expect(within(inspector).getByText("was: empty").textContent).toEqual("was: empty");
    });
  }, 20_000);
});

async function finishWithFeedback(workspace: string): Promise<void> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  await answerInInspector("changes_requested", { review_feedback: "Shorter." });
  await screen.findByRole("row", { name: /^004-review-2.*waiting/ });
  await answerInInspector("approved", {}, "Visit 4, review");
  await screen.findByText("finished");
}

async function openEditForm(visitId: string, inspectorName: string): Promise<HTMLElement> {
  await openVisitInspector(visitId, inspectorName);
  const inspector = await screen.findByRole("complementary", { name: inspectorName });
  await userEvent.click(within(inspector).getByRole("button", { name: "Edit the answer" }));

  return inspector;
}
