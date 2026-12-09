// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitsForRelease } from "../../../src/backend/fake-agents.fixtures";
import { closeStudios } from "./app-page.fixtures";
import { startReviewLoop, withScratchWorkspace } from "./test-run-page.fixtures";

afterEach(closeStudios);

describe("App live transcript", () => {
  it("shows Reading the brief in the Transcript of Visit 1, write while the agent is still running", async () => {
    const releaseFolder = mkdtempSync(join(tmpdir(), "floor-release-"));
    const releasePath = join(releaseFolder, "release");

    try {
      await withScratchWorkspace(waitsForRelease(releasePath), async (workspace) => {
        await startReviewLoop(workspace);
        const row = await screen.findByRole("row", { name: /^001-write-1/ });
        await userEvent.click(within(row).getByText("001-write-1"));
        const inspector = await screen.findByRole("complementary", { name: "Visit 1, write" });
        await userEvent.click(await within(inspector).findByRole("tab", { name: "Transcript" }, { timeout: 5_000 }));
        const transcript = within(inspector).getByRole("tabpanel", { name: "Transcript" });

        expect(await within(transcript).findByText("Reading the brief", undefined, { timeout: 5_000 })).toBeTruthy();
      });
    } finally {
      writeFileSync(releasePath, "");
      rmSync(releaseFolder, { recursive: true, force: true });
    }
  }, 30_000);
});
