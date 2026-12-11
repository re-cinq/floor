// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

async function duplicateAlphaAs(dir: string, id: string): Promise<void> {
  writeExperimentFile(dir, { id: "alpha", ...createGitSubjectRepo() });
  await openPage(EXPERIMENTS_COLLECTION, { dir });
  await userEvent.click(await screen.findByText("alpha"));
  await userEvent.click(await screen.findByRole("button", { name: /^duplicate$/i }));
  await userEvent.type(await screen.findByRole("textbox", { name: /id/i }), id);
  await userEvent.click(await screen.findByRole("button", { name: /^duplicate$/i }));
}

describe("App sidebar, duplicate experiment", () => {
  // lore:validates docs/experiments.md#duplicate
  it("copies the opened experiment under a new id", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    await duplicateAlphaAs(dir, "alpha-copy");

    await screen.findByText("alpha-copy");
    const copy = JSON.parse(readFileSync(join(dir, "experiments", "alpha-copy", "experiment.json"), "utf8")) as Record<string, unknown>;

    expect(copy).toEqual(expect.objectContaining({ id: "alpha-copy", line: "review-loop" }));
  });

  it("refuses an id already used in an alert", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    await duplicateAlphaAs(dir, "alpha");

    expect((await screen.findByRole("alert")).textContent).toMatch(/already exists/);
  });
});
