// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionView } from "../../../src/backend/collection-view";
import { stationVersionOf } from "../../../src/backend/experiments/station-version";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const DRAFT_VERSION = stationVersionOf(collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] }), "review-loop", "draft");
const ARMS = ["claude-haiku-5-5", "claude-sonnet-5-5"];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

async function openAlphaPlan(states: ("done" | "error")[]): Promise<{ dir: string; panel: HTMLElement }> {
  const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

  writeExperimentFile(dir, { id: "alpha", ...createGitSubjectRepo(), replicates: 2, arms: ARMS.map((model) => ({ model })) });
  states.forEach((state, index) => writeCell(dir, { arm: ARMS[index % 2]!, replicate: Math.floor(index / 2) + 1, state }));
  await openPage(EXPERIMENTS_COLLECTION, { dir });
  await userEvent.click(await screen.findByText("alpha"));
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));

  return { dir, panel: await screen.findByRole("tabpanel", { name: /^plan$/i }) };
}

function writeCell(dir: string, cell: { arm: string; replicate: number; state: "done" | "error" }): void {
  const folder = join(dir, "experiments", "alpha", "cells", DRAFT_VERSION, "t-1", cell.arm, `rep-${cell.replicate}`);

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({
      task: "t-1",
      arm: cell.arm,
      replicate: cell.replicate,
      permission: "acceptEdits",
      state: cell.state,
      fingerprint: { station_version: DRAFT_VERSION, prompt_sha256: "p", model: cell.arm, cli_version: "2.1.0", start_sha: "c" },
      ...(cell.state === "done" ? { outcome: "success" } : { reason: "rate limit" }),
      produced: [],
      exit_code: cell.state === "done" ? 0 : 1,
      wall_ms: 5,
      started_at: "2026-12-12T00:00:00.000Z",
    }),
  );
}

async function buttonsOf(panel: HTMLElement): Promise<{ name: string | null; disabled: boolean }[]> {
  await within(panel).findByText(/ of \d+ done/);

  return within(panel).getAllByRole("button").filter((button) => /^(start|resume|cancel|rerun errors)$/i.test(button.textContent)).map((button) => ({ name: button.textContent, disabled: (button as HTMLButtonElement).disabled }));
}

async function waitUntilSaveSettles(): Promise<void> {
  await waitFor(() => {
    if (!(screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement).disabled) throw new Error("save button is still enabled");
  });
}

describe("App experiment Plan tab when no cell is waiting", () => {
  it("shows a disabled Resume and All cells are done when 4 of 4 cells are done", async () => {
    const { panel } = await openAlphaPlan(["done", "done", "done", "done"]);

    await within(panel).findByText("All cells are done");

    expect(await buttonsOf(panel)).toEqual([{ name: "Resume", disabled: true }]);
  });

  it("shows a disabled Resume, All cells are done and Rerun errors when 3 cells are done and 1 is an error", async () => {
    const { panel } = await openAlphaPlan(["done", "done", "done", "error"]);

    await within(panel).findByText("All cells are done");

    expect(await buttonsOf(panel)).toEqual([{ name: "Resume", disabled: true }, { name: "Rerun errors", disabled: false }]);
  });

  it("brings back an enabled Resume without All cells are done when a third model adds 2 waiting cells", async () => {
    await openAlphaPlan(["done", "done", "done", "done"]);
    await userEvent.click(screen.getByRole("tab", { name: /^edit$/i }));
    await userEvent.type(await screen.findByRole("textbox", { name: /add a model/i }), "claude-opus-5-5");
    await userEvent.click(screen.getByRole("button", { name: /^add$/i }));
    await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitUntilSaveSettles();
    await userEvent.click(screen.getByRole("tab", { name: /^plan$/i }));
    const panel = await screen.findByRole("tabpanel", { name: /^plan$/i });

    await within(panel).findByText("4 of 6 done, 0.00 USD spent");

    expect({ buttons: await buttonsOf(panel), allDone: within(panel).queryByText("All cells are done") }).toEqual({ buttons: [{ name: "Resume", disabled: false }], allDone: null });
  });
});
