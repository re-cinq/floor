// @vitest-environment jsdom
import { basename, join } from "node:path";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { answerInInspector, cellsOf, findWaitingReview, openVisitInspector, startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

function addressKey(key: string): string | null {
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get(key);
}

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
});

async function finishReviewLoop(workspace: string): Promise<void> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  await answerInInspector("approved");
  await screen.findByText("finished");
}

async function openReviewInspector(): Promise<HTMLElement> {
  await openVisitInspector("002-review-1", "Visit 2, review");

  return screen.findByRole("complementary", { name: "Visit 2, review" });
}

async function finishAndReplayFromReview(workspace: string): Promise<string> {
  await finishReviewLoop(workspace);
  const oldRun = addressKey("test") ?? "";
  const [oldName] = readdirSync(workspace);
  const inspector = await openReviewInspector();
  await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));
  await waitFor(() => expect(addressKey("test")).not.toBe(oldRun));

  return join(workspace, oldName);
}
