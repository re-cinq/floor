// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

describe("App sidebar, experiments", () => {
  it("lists each experiment of the open pack, by id, under an Experiments heading", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();

    writeExperimentFile(dir, { id: "alpha", ...repo });
    writeExperimentFile(dir, { id: "beta", ...repo });
    await openPage(EXPERIMENTS_COLLECTION, { dir });

    const experiments = within(await screen.findByRole("navigation", { name: "Experiments" }));

    expect((await experiments.findAllByRole("listitem")).map((listing) => listing.textContent)).toEqual(["alpha", "beta"]);
  });
});
