// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

async function createNamed(id: string): Promise<void> {
  await userEvent.click(await screen.findByRole("button", { name: /^new experiment$/i }));
  await userEvent.type(await screen.findByRole("textbox", { name: /id/i }), id);
  await userEvent.click(await screen.findByRole("button", { name: /^create$/i }));
}

describe("App sidebar, new experiment", () => {
  it("creates experiments/<id>/ and lists it", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    await openPage(EXPERIMENTS_COLLECTION, { dir });
    await createNamed("gamma");

    await screen.findByText("gamma");
    await waitFor(() => expect(existsSync(join(dir, "experiments", "gamma", "experiment.json"))).toBe(true));
  });

  it("refuses an id already used in an alert", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    writeExperimentFile(dir, { id: "alpha", ...createGitSubjectRepo() });
    await openPage(EXPERIMENTS_COLLECTION, { dir });
    await createNamed("alpha");

    expect((await screen.findByRole("alert")).textContent).toMatch(/already exists/);
  });
});
