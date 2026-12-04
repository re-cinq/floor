// @vitest-environment jsdom
import { basename, join } from "node:path";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT, WRITES_ITS_PROMPT } from "../../../src/backend/test-run-session.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { addressKey, answerInInspector, chosenOptionOf, inspectorTab, cellsOf, finishReviewLoop, findRunHeader, findWaitingReview, openReviewInspector, openStartScreen, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App visit Inspector of a finished review-loop run", () => {
  it("moves the address to a new test run when Run again from here is clicked on 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      await answerInInspector("approved");
      await screen.findByText("finished");
      const oldRun = addressKey("test");
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));

      await waitFor(() => expect({ replayed: addressKey("test") !== oldRun, test: addressKey("test") }).toEqual({ replayed: true, test: expect.stringMatching(/\S/) }));
    });
  }, 20_000);

  it("shows no Run again from here on 002-review-1 while review-loop waits at it", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const inspector = await openReviewInspector();

      expect(within(inspector).queryByRole("button", { name: "Run again from here" })).toBeNull();
    });
  }, 20_000);

  it("shows 001-write-1 answered and 002-review-1 waiting in the run replayed from 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishAndReplayFromReview(workspace);
      const review = cellsOf(await findWaitingReview());
      const write = cellsOf(await screen.findByRole("row", { name: /^001-write-1/ }));

      expect({ write, review }).toEqual({
        write: ["001-write-1", "write", "success", "8.4 s", "$0.0421", "Open"],
        review: ["002-review-1", "review", "waiting", "", "not stated", "Open"],
      });
    });
  }, 20_000);

  it("says 'Replayed from 002-review-1 of <old run>' in the replayed run's title area", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const oldFolder = await finishAndReplayFromReview(workspace);
      const origin = `Replayed from 002-review-1 of ${basename(oldFolder)}`;

      const oldRunButton = await screen.findByRole("button", { name: basename(oldFolder) });

      expect(oldRunButton.parentElement?.textContent).toBe(origin);
    });
  }, 20_000);

  it("moves the address back to the old run when its name is clicked in the replayed run's title area", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const oldFolder = await finishAndReplayFromReview(workspace);

      await userEvent.click(await screen.findByRole("button", { name: basename(oldFolder) }));

      await waitFor(() => expect(addressKey("test")).toBe(oldFolder));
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
      const inspector = await openReviewInspector();

      await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));

      expect({ alert: (await screen.findByRole("alert")).textContent, test: addressKey("test") }).toEqual({
        alert: expect.stringContaining("the line on disk no longer sends 001-write-1's success to review"),
        test: oldRun,
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 20_000);

  it("starts the replayed 001-write-1 with '--dangerously-skip-permissions' when 'bypass, as in the pod' is chosen in the run header of a run started on acceptEdits", async () => {
    await withScratchWorkspace(WRITES_ITS_PROMPT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test") ?? "";
      await openVisitInspector("001-write-1", "Visit 1, write");
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      await userEvent.selectOptions(within(await findRunHeader()).getByRole("combobox", { name: "Permission" }), "bypass, as in the pod");
      await runAgainFromHere(inspector, oldRun);
      await findWaitingReview();

      expect(newestRunDraft(workspace, "001-write-1")).toEqual(expect.stringContaining("--dangerously-skip-permissions"));
    });
  }, 20_000);

  it("starts the replayed 001-write-1 with '--dangerously-skip-permissions' when bypass is chosen and topic is edited to storms before Run again with these inputs", async () => {
    await withScratchWorkspace(WRITES_ITS_PROMPT, async (workspace) => {
      await finishReviewLoop(workspace);
      await openVisitInspector("001-write-1", "Visit 1, write");
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      await userEvent.selectOptions(within(await findRunHeader()).getByRole("combobox", { name: "Permission" }), "bypass, as in the pod");
      await userEvent.click(within(await inspectorTab(inspector, "What went in")).getByRole("button", { name: "Edit inputs" }));
      const topicField = await within(inspector).findByRole("textbox", { name: "topic" });
      await userEvent.clear(topicField);
      await userEvent.type(topicField, "storms");
      await userEvent.click(within(inspector).getByRole("button", { name: "Run again with these inputs" }));
      await findWaitingReview();

      expect(newestRunDraft(workspace, "001-write-1")).toEqual(expect.stringContaining("--dangerously-skip-permissions"));
    });
  }, 20_000);

  it("starts the replayed 003-write-2 with '--dangerously-skip-permissions' when bypass is chosen and 002-review-1's answer is edited to changes_requested with 'Shorter.' in a run started on acceptEdits", async () => {
    await withScratchWorkspace(WRITES_ITS_PROMPT, async (workspace) => {
      await finishReviewLoop(workspace);
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      await userEvent.selectOptions(within(await findRunHeader()).getByRole("combobox", { name: "Permission" }), "bypass, as in the pod");
      await userEvent.click(within(inspector).getByRole("button", { name: "Edit the answer" }));
      await userEvent.click(await within(inspector).findByRole("radio", { name: "changes_requested" }));
      await userEvent.type(await within(inspector).findByRole("textbox", { name: "review_feedback" }), "Shorter.");
      await userEvent.click(within(inspector).getByRole("button", { name: "Replay with changes_requested" }));
      await screen.findByRole("row", { name: /^004-review-2.*waiting/ });

      expect(newestRunDraft(workspace, "003-write-2")).toEqual(expect.stringContaining("--dangerously-skip-permissions"));
    });
  }, 20_000);

  it("checks acceptEdits in the run header of a past run whose run.json records no permission", async () => {
    const { scratch, runEnv } = fakeClaudeScratch("floor-past-run-", WRITES_DRAFT);

    try {
      const workspace = join(scratch, "workspace");
      mkdirSync(workspace);
      const { dir, studio } = await openStartScreen(runEnv);
      await startReviewLoop(workspace, "bypass, as in the pod");
      await findWaitingReview();
      await studio.close();
      cleanup();
      const summaryPath = join(workspace, readdirSync(workspace).sort().at(-1) ?? "", "run.json");
      const summary: Record<string, unknown> = JSON.parse(readFileSync(summaryPath, "utf8"));
      delete summary.permission;
      writeFileSync(summaryPath, JSON.stringify(summary));
      await openPage(REVIEW_LOOP_COLLECTION.slice(), { dir, hash: "&line=review-loop", runEnv });
      const picker = await screen.findByRole("combobox", { name: "Runs" });
      await userEvent.selectOptions(picker, await within(picker).findByRole("option", { name: /stopped/ }));
      await userEvent.click(screen.getByRole("button", { name: "Open" }));
      const permission = await within(await findRunHeader()).findByRole("combobox", { name: "Permission" });

      expect(chosenOptionOf(permission)).toBe("acceptEdits");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 20_000);

  it("opens 002-review-1 of a run stopped while it waited on What went in, and What came out says it has no answer", async () => {
    const { scratch, runEnv } = fakeClaudeScratch("floor-past-run-", WRITES_DRAFT);

    try {
      const workspace = join(scratch, "workspace");
      mkdirSync(workspace);
      const { dir, studio } = await openStartScreen(runEnv);
      await startReviewLoop(workspace);
      await findWaitingReview();
      await studio.close();
      cleanup();
      await openPage(REVIEW_LOOP_COLLECTION.slice(), { dir, hash: "&line=review-loop", runEnv });
      const picker = await screen.findByRole("combobox", { name: "Runs" });
      await userEvent.selectOptions(picker, await within(picker).findByRole("option", { name: /stopped/ }));
      await userEvent.click(screen.getByRole("button", { name: "Open" }));
      await openVisitInspector("002-review-1", "Visit 2, review");
      const inspector = await screen.findByRole("complementary", { name: "Visit 2, review" });

      const wentInSelected = within(inspector).getByRole("tab", { name: "What went in" }).getAttribute("aria-selected");
      const cameOut = await inspectorTab(inspector, "What came out");

      expect({ wentInSelected, cameOut: cameOut.textContent }).toEqual({ wentInSelected: "true", cameOut: expect.stringContaining("This visit has no answer.") });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 20_000);

  it("checks 'bypass, as in the pod' in the run header of a run started on bypass", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace, "bypass, as in the pod");
      await findWaitingReview();
      await answerInInspector("approved");
      await screen.findByText("finished");
      const permission = await within(await findRunHeader()).findByRole("combobox", { name: "Permission" });

      expect(chosenOptionOf(permission)).toBe("bypass, as in the pod");
    });
  }, 20_000);

  it("shows no Permission in visit 1's Inspector of a finished run", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      await openVisitInspector("001-write-1", "Visit 1, write");
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });

      expect({
        select: within(inspector).queryByRole("combobox", { name: "Permission" }),
        help: within(inspector).queryByRole("button", { name: "About Permission" }),
      }).toEqual({ select: null, help: null });
    });
  }, 20_000);

  it("shows Cancel and no Permission in the run header while review-loop waits at 002-review-1", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await startReviewLoop(workspace);
      await findWaitingReview();
      const header = await findRunHeader();

      expect({
        cancel: within(header).queryByRole("button", { name: "Cancel" }) !== null,
        permission: within(header).queryByRole("combobox", { name: "Permission" }),
      }).toEqual({ cancel: true, permission: null });
    });
  }, 20_000);
});

async function finishAndReplayFromReview(workspace: string): Promise<string> {
  await finishReviewLoop(workspace);
  const oldRun = addressKey("test") ?? "";
  const [oldName] = readdirSync(workspace);
  const inspector = await openReviewInspector();
  await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));
  await waitFor(() => expect(addressKey("test")).not.toBe(oldRun));

  return join(workspace, oldName);
}

async function runAgainFromHere(inspector: HTMLElement, oldRun: string | undefined): Promise<void> {
  await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));
  await waitFor(() => expect(addressKey("test")).not.toBe(oldRun));
}

function newestRunDraft(workspace: string, visitId: string): string {
  return readFileSync(join(workspace, readdirSync(workspace).sort().at(-1) ?? "", "visits", visitId, "outputs", "draft.md"), "utf8");
}
