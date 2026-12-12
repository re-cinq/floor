// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { agentMarkdown, lineYaml } from "../../../src/backend/collection-view.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

const HUMAN_ONLY_COLLECTION: CollectionFile[] = [
  { path: "flow/assembly-line.yaml", text: lineYaml("flow", "worker") },
  { path: "flow/agents/worker.md", text: agentMarkdown("Work {ticket}.") },
  { path: "approval/assembly-line.yaml", text: lineYaml("approval", "worker").replace("kind: agent", "kind: human").replace("    agent_definition: worker\n", "") },
];

describe("App experiment plan and editor edges", () => {
  it("refuses the plan of experiment alpha with replicates 0 in an alert and writes no plan.json", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    writeExperimentFile(dir, { id: "alpha", ...createGitSubjectRepo(), replicates: 0 });
    await openPage(EXPERIMENTS_COLLECTION, { dir });
    await userEvent.click(await screen.findByText("alpha"));
    await userEvent.click(await screen.findByRole("tab", { name: /plan/i }));

    const alert = (await screen.findByRole("alert")).textContent;

    expect({ alert, planWritten: existsSync(join(dir, "experiments", "alpha", "plan.json")) }).toEqual({ alert: expect.stringMatching(/replicates/), planWritten: false });
  });

  it("marks the link of the opened experiment alpha with aria-current page", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    writeExperimentFile(dir, { id: "alpha", ...createGitSubjectRepo() });
    await openPage(EXPERIMENTS_COLLECTION, { dir });
    await userEvent.click(await screen.findByText("alpha"));

    await waitFor(() => expect(screen.getByRole("link", { name: "alpha" }).getAttribute("aria-current")).toBe("page"));
  });

  it("leaves Station empty when the chosen Line has only human stations", async () => {
    const dir = collectionOnDisk(HUMAN_ONLY_COLLECTION);

    writeExperimentFile(dir, { id: "alpha", ...createGitSubjectRepo(), line: "flow", station: "work" });
    await openPage(HUMAN_ONLY_COLLECTION, { dir });
    await userEvent.click(await screen.findByText("alpha"));
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: /line/i }), "approval");

    expect((await screen.findByRole("list", { name: "Problems" })).textContent).toBe("station: Too small: expected string to have >=1 characters");
  });

  it("starts a new experiment of a pack with no lines with an empty Line", async () => {
    const dir = collectionOnDisk([]);

    await openPage([], { dir });
    await userEvent.click(await screen.findByRole("button", { name: /^new experiment$/i }));
    await userEvent.type(await screen.findByRole("textbox", { name: /id/i }), "gamma");
    await userEvent.click(await screen.findByRole("button", { name: /^create$/i }));
    await userEvent.click(await screen.findByText("gamma"));

    expect((await screen.findByRole("list", { name: "Problems" })).textContent).toMatch(/^line: Too small: expected string to have >=1 characters/);
  });
});
