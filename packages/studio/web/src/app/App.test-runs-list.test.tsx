// @vitest-environment jsdom
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { WORKER_COLLECTION } from "../../../src/backend/collection-view.fixtures";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { WRITES_DRAFT } from "../../../src/backend/test-run-session.fixtures";
import { closeStudios, reloadPage } from "./app-page.fixtures";
import { findSelectedWaitingReview, pageCatchesUp, secondClientOf, startReviewLoop, visitIdOf, withScratchWorkspace } from "./test-run-page.fixtures";

const configHome = mkdtempSync(join(tmpdir(), "floor-config-home-"));

afterEach(async () => {
  await closeStudios();
  vi.unstubAllEnvs();
});

afterAll(() => rmSync(configHome, { recursive: true, force: true }));

async function showRunsListOfWaitingRun(workspace: string): Promise<{ picker: HTMLElement; run: string }> {
  await startReviewLoop(workspace);
  await findSelectedWaitingReview();

  const hash = new URLSearchParams(window.location.hash.slice(1));
  const run = hash.get("test") ?? "";
  hash.delete("test");
  window.location.hash = hash.toString();
  reloadPage();

  return { picker: await screen.findByRole("combobox", { name: "Runs" }), run };
}

function pastRunsOf(picker: HTMLElement): (string | null)[] {
  return within(picker)
    .getAllByRole("option")
    .filter((option) => option.textContent !== "New run")
    .map((option) => option.textContent);
}

describe("App line screen, runs picker", () => {
  it("lists the started review-loop run as waiting with its run folder name", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", configHome);

    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const { picker } = await showRunsListOfWaitingRun(workspace);

      expect(pastRunsOf(picker)).toEqual([expect.stringMatching(/^\S.* · waiting · review-loop-\d{8}-\d{6}$/)]);
    });
  }, 20_000);

  it("lists the run as finished when a second client approves its review", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", configHome);

    await withScratchWorkspace(WRITES_DRAFT, async (workspace, openedFolders, studio) => {
      const { picker, run } = await showRunsListOfWaitingRun(workspace);
      const { connection } = await secondClientOf(studio);

      try {
        await connection.reportTest({ run, visit: await visitIdOf(connection, run, "002-review-1"), outcome: "approved", produced: {} });

        await waitFor(() => expect(pastRunsOf(picker)).toEqual([expect.stringMatching(/^\S.* · finished · review-loop-\d{8}-\d{6}$/)]));
      } finally {
        connection.close();
      }
    });
  }, 20_000);

  it("opens the run screen of review-loop when its run is chosen and Open is clicked", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", configHome);

    await withScratchWorkspace(WRITES_DRAFT, async (workspace) => {
      const { picker, run } = await showRunsListOfWaitingRun(workspace);

      await userEvent.selectOptions(picker, run);
      await userEvent.click(screen.getByRole("button", { name: "Open" }));

      const heading = await screen.findByRole("heading", { name: "review-loop test run" });

      expect({ test: new URLSearchParams(window.location.hash.slice(1)).get("test"), heading: Boolean(heading) }).toEqual({ test: run, heading: true });
    });
  }, 20_000);

  it("lists only New run on the flow line when only review-loop has a run", async () => {
    vi.stubEnv("XDG_CONFIG_HOME", configHome);

    await withScratchWorkspace(
      WRITES_DRAFT,
      async (workspace) => {
        await showRunsListOfWaitingRun(workspace);
        const hash = new URLSearchParams(window.location.hash.slice(1));
        hash.set("line", "flow");
        window.location.hash = hash.toString();
        reloadPage();
        await pageCatchesUp();

        const picker = await screen.findByRole("combobox", { name: "Runs" });

        expect(within(picker).getAllByRole("option").map((option) => option.textContent)).toEqual(["New run"]);
      },
      [...REVIEW_LOOP_COLLECTION, ...WORKER_COLLECTION],
    );
  }, 20_000);
});
