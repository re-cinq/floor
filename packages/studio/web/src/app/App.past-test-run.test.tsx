// @vitest-environment jsdom
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudio, closeStudios, openPage } from "./app-page.fixtures";
import { answerInInspector, bagRowsOf, chosenOptionOf, findRunHeader, findWaitingReview, openStartScreen, startReviewLoop } from "./test-run-page.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";

afterEach(closeStudios);

async function reopenRestartedRun(whenOpen: () => Promise<void>, permission?: string): Promise<void> {
  const { scratch, runEnv } = fakeClaudeScratch("floor-past-run-", WRITES_DRAFT);

  try {
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);
    const { dir, studio } = await openStartScreen(runEnv);
    await startReviewLoop(workspace, permission);
    await findWaitingReview();
    await closeStudio(studio);
    cleanup();

    await openPage(REVIEW_LOOP_COLLECTION.slice(), { dir, hash: "&line=review-loop", runEnv });
    const picker = await screen.findByRole("combobox", { name: "Runs" });
    const reopenedRun = await within(picker).findByRole("option", { name: /review-loop/ });
    await userEvent.selectOptions(picker, reopenedRun);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await whenOpen();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe("App test run opened after a studio restart", () => {
  it("keeps 002-review-1 waiting with Cancel and its answer form when the floor's state outlives the studio", async () => {
    await reopenRestartedRun(async () => {
      await findWaitingReview();
      await screen.findByRole("button", { name: "Cancel" });

      expect(screen.queryByText("stopped")).toBeNull();
    });
  }, 20_000);

  it("shows the Bag table of a run kept across a restart with topic tides by start and draft as file · 21 B", async () => {
    await reopenRestartedRun(async () => {
      const table = await screen.findByRole("table", { name: "Bag" });

      expect(bagRowsOf(table)).toEqual([
        { name: "topic", kind: "value", value: "tides", by: "start" },
        { name: "draft", kind: "file", value: "file · 21 B", by: "001-write-1" },
      ]);
    });
  }, 20_000);

  it("checks 'bypass, as in the pod' in the run header of a run started on bypass and kept across a restart", async () => {
    await reopenRestartedRun(async () => {
      await findWaitingReview();
      await answerInInspector("approved");
      await screen.findByText("finished");
      const permission = await within(await findRunHeader()).findByRole("combobox", { name: "Permission" });

      expect(chosenOptionOf(permission)).toBe("bypass, as in the pod");
    }, "bypass, as in the pod");
  }, 20_000);
});
