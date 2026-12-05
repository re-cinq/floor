// @vitest-environment jsdom
import { basename, join } from "node:path";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { collectionOnDisk, fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { addressKey, chosenOptionOf, finishReviewLoop, findRunHeader, openReviewInspector, openVisitInspector, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App test run header of a finished review-loop run", () => {
  it("closes the About Permission help on Escape and leaves visit 1's Inspector open", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      await openVisitInspector("001-write-1", "Visit 1, write");

      await userEvent.click(within(await findRunHeader()).getByRole("button", { name: "About Permission" }));
      await userEvent.keyboard("{Escape}");

      expect({
        help: screen.queryByRole("dialog", { name: "Permission" }),
        inspector: screen.queryByRole("complementary", { name: "Visit 1, write" })?.getAttribute("aria-label"),
        visit: addressKey("visit"),
      }).toEqual({ help: null, inspector: "Visit 1, write", visit: "001-write-1" });
    });
  }, 20_000);

  it("checks acceptEdits in the old run's header when its name is followed back from a run replayed on bypass", async () => {
    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      await finishReviewLoop(workspace);
      const oldRun = addressKey("test") ?? "";
      const oldFolder = join(workspace, readdirSync(workspace)[0]);
      await openVisitInspector("001-write-1", "Visit 1, write");
      const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });
      await userEvent.selectOptions(within(await findRunHeader()).getByRole("combobox", { name: "Permission" }), "bypass, as in the pod");
      await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));
      await waitFor(() => {
        if (addressKey("test") === oldRun) throw new Error("still on the old run");
      });

      await userEvent.click(await screen.findByRole("button", { name: basename(oldFolder) }));
      await waitFor(() => {
        if (addressKey("test") !== oldFolder) throw new Error("not back on the old run");
      });
      await screen.findByText("finished");

      expect(chosenOptionOf(await within(await findRunHeader()).findByRole("combobox", { name: "Permission" }))).toBe("acceptEdits");
    });
  }, 20_000);

  it("shows the replay refusal in an alert inside the run header when the line on disk no longer sends 001-write-1's success to review", async () => {
    const { scratch, runEnv } = fakeClaudeScratch("floor-test-page-", WRITES_DRAFT);
    const dir = collectionOnDisk(REVIEW_LOOP_COLLECTION);
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);

    try {
      await openPage([], { dir, hash: "&line=review-loop&test=new", runEnv });
      await finishReviewLoop(workspace);
      const lineFile = join(dir, "review-loop", "assembly-line.yaml");
      writeFileSync(lineFile, readFileSync(lineFile, "utf8").replace("to: review\n      on: success", "to: abandoned\n      on: success"));
      const inspector = await openReviewInspector();

      await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));

      expect((await within(await findRunHeader()).findByRole("alert")).textContent).toEqual(expect.stringContaining("the line on disk no longer sends 001-write-1's success to review"));
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 20_000);
});
