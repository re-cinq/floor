// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

describe("App experiment open", () => {
  it("opens experiment alpha in the main pane and keeps experiment=alpha in the URL", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();

    writeExperimentFile(dir, { id: "alpha", ...repo });
    await openPage(EXPERIMENTS_COLLECTION, { dir });

    const sidebar = within(await screen.findByRole("navigation", { name: "Experiments" }));

    await userEvent.click(await sidebar.findByText("alpha"));
    const lineSelect = await screen.findByRole("combobox", { name: /line/i });

    expect({
      fragmentHasExperiment: window.location.hash.includes("experiment=alpha"),
      lineInMain: within(screen.getByRole("main")).queryByRole("combobox", { name: /line/i }) === lineSelect,
      lineInSidebar: sidebar.queryByRole("combobox", { name: /line/i }) !== null,
    }).toEqual({ fragmentHasExperiment: true, lineInMain: true, lineInSidebar: false });
  });
});
