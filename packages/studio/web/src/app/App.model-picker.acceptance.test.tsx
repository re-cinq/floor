// @vitest-environment jsdom
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { agentMarkdown } from "../../../src/backend/collection-view.fixtures";
import { isExecutable } from "../../../src/backend/host-cli";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const NEWLINE = String.fromCharCode(10);
const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function cliRunEnv(): Record<string, string> {
  const scratch = mkdtempSync(join(tmpdir(), "studio-picker-cli-"));
  const bin = join(scratch, "bin");
  const directories = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const hostGit = directories.map((directory) => join(directory, "git")).find(isExecutable);
  const cleanDirectories = directories.filter((directory) => !["claude", "codex", "gemini", "gh"].some((cli) => isExecutable(join(directory, cli))));

  scratches.push(scratch);
  mkdirSync(bin);
  if (hostGit) symlinkSync(hostGit, join(bin, "git"));
  writeFileSync(join(bin, "claude"), ["#!/bin/sh", "exit 0", ""].join(NEWLINE), { mode: 0o755 });
  writeFileSync(
    join(bin, "codex"),
    ["#!/bin/sh", `if [ "$1" = "debug" ] && [ "$2" = "models" ]; then echo '{"models":[{"slug":"gpt-a","visibility":"list"}]}'; exit 0; fi`, "exit 1", ""].join(NEWLINE),
    { mode: 0o755 },
  );

  return { PATH: [bin, ...cleanDirectories].join(delimiter) };
}

function collectionWithAgentModels(extraFrontmatter = "") {
  const agentText = agentMarkdown(
    "Draft {ticket}.",
    [
      "model: claude-sonnet-5-5",
      "model_fallback: gemini-x",
      "prices:",
      "  claude-sonnet-5-5:",
      "    input_per_million: 3",
      "    output_per_million: 15",
      extraFrontmatter,
      "",
    ]
      .filter((line, index, lines) => line !== "" || index === lines.length - 1)
      .join(NEWLINE),
  );

  return EXPERIMENTS_COLLECTION.map((file) => (file.path === "review-loop/agents/draft-writer.md" ? { ...file, text: agentText } : file));
}

function readInitialPickerState(modelsGroup: HTMLElement) {
  const sonnetBox = within(modelsGroup).getByRole("checkbox", { name: /^claude-sonnet-5-5(\s|$)/ }) as HTMLInputElement;
  const gptBox = within(modelsGroup).getByRole("checkbox", { name: /^gpt-a(\s|$)/ }) as HTMLInputElement;
  const geminiBox = within(modelsGroup).getByRole("checkbox", { name: /^gemini-x(\s|$)/ }) as HTMLInputElement;

  return {
    sonnetChecked: sonnetBox.checked,
    gptChecked: gptBox.checked,
    geminiDisabled: geminiBox.disabled,
    hasGeminiReason: Boolean(within(modelsGroup).getByText(/gemini is not on the PATH/)),
    hasAgentsModelMark: Boolean(within(modelsGroup).getByText(/agent's model/i)),
    hasPrice: Boolean(within(modelsGroup).getByText(/\$3 in, \$15 out per million/)),
    hasMissingPriceLabel: within(modelsGroup).getAllByText(/unpriced/i).length > 0,
    sixCells: Boolean(screen.getByText(/2 tasks\s*×\s*1 models?\s*×\s*3 replicates\s*=\s*6 cells/i)),
  };
}

async function tickGptAndAddExisting(modelsGroup: HTMLElement) {
  const gptBox = within(modelsGroup).getByRole("checkbox", { name: /^gpt-a(\s|$)/ }) as HTMLInputElement;

  await userEvent.click(gptBox);
  const twelveCellsAfterTick = Boolean(await screen.findByText(/2 tasks\s*×\s*2 models?\s*×\s*3 replicates\s*=\s*12 cells/i));

  await userEvent.click(gptBox);
  await userEvent.type(screen.getByRole("textbox", { name: /add a model/i }), "gpt-a");
  await userEvent.click(screen.getByRole("button", { name: /^add$/i }));
  const gptBoxesAfterAdd = within(modelsGroup).getAllByRole("checkbox", { name: /^gpt-a(\s|$)/ });

  return { twelveCellsAfterTick, gptCountAfterAdd: gptBoxesAfterAdd.length, gptCheckedAfterAdd: (gptBoxesAfterAdd[0] as HTMLInputElement).checked };
}

async function refreshAfterAgentUpdate(dir: string, modelsGroup: HTMLElement) {
  const updatedAgent = collectionWithAgentModels(["  claude-fresh:", "    input_per_million: 1", "    output_per_million: 2"].join(NEWLINE)).find(
    (file) => file.path === "review-loop/agents/draft-writer.md",
  );

  if (updatedAgent) writeFileSync(join(dir, updatedAgent.path), updatedAgent.text);
  await userEvent.click(screen.getByRole("button", { name: /^refresh$/i }));
  const freshBox = (await within(modelsGroup).findByRole("checkbox", { name: /^claude-fresh(\s|$)/ })) as HTMLInputElement;

  return {
    sonnetChecked: (within(modelsGroup).getByRole("checkbox", { name: /^claude-sonnet-5-5(\s|$)/ }) as HTMLInputElement).checked,
    gptChecked: (within(modelsGroup).getByRole("checkbox", { name: /^gpt-a(\s|$)/ }) as HTMLInputElement).checked,
    freshChecked: freshBox.checked,
  };
}

async function checkPlanBeforeAndAfterSave() {
  await userEvent.click(screen.getByRole("tab", { name: /^plan$/i }));
  const unsavedNotice = Boolean(await screen.findByText(/Save to plan your latest edits/));

  await userEvent.click(screen.getByRole("tab", { name: /^edit$/i }));
  await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
  await waitUntilSaveSettles();
  await userEvent.click(screen.getByRole("tab", { name: /^plan$/i }));

  return { unsavedNotice, missingPricePlanWarning: Boolean(await screen.findByText(/No price for gpt-a: their cost is not known/)) };
}

async function editEffortAndSave(modelsGroup: HTMLElement, experimentFile: string) {
  const sonnetBox = await within(modelsGroup).findByRole("checkbox", { name: /^claude-sonnet-5-5(\s|$)/ });
  const gptBox = within(modelsGroup).getByRole("checkbox", { name: /^gpt-a(\s|$)/ });

  await userEvent.selectOptions(effortSelectFor(modelsGroup, sonnetBox), "high");
  await userEvent.click(gptBox);
  await userEvent.click(screen.getByRole("button", { name: /^save$/i }));
  await waitUntilSaveSettles();

  return { saved: JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>, sonnetBox, gptBox };
}

function effortSelectFor(modelsGroup: HTMLElement, checkbox: HTMLElement): HTMLSelectElement {
  let current: HTMLElement | null = checkbox.parentElement;

  while (current && current !== modelsGroup) {
    const selects = within(current).queryAllByRole("combobox");

    if (selects.length === 1) return selects[0] as HTMLSelectElement;
    current = current.parentElement;
  }

  throw new Error("could not find effort select beside model checkbox");
}

async function waitUntilSaveSettles(): Promise<void> {
  await waitFor(() => {
    const save = screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement;

    if (!save.disabled) throw new Error("save button is still enabled");
  });
}

describe("App experiment model picker", () => {
  it("lists models with prices and availability, updates cell count on tick/add/refresh, and marks cost-missing arms on Plan", async () => {
    const collectionFiles = collectionWithAgentModels();
    const dir = collectionOnDisk(collectionFiles);
    const repo = createGitSubjectRepo();

    writeExperimentFile(dir, {
      id: "alpha",
      ...repo,
      replicates: 3,
      arms: [{ model: "claude-sonnet-5-5" }],
      tasks: [
        { id: "t-1", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
        { id: "t-2", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-2.md" }, repo: { git: "subject" } } },
      ],
    });
    await openPage(collectionFiles, { dir, runEnv: cliRunEnv() });
    await userEvent.click(await screen.findByText("alpha"));

    const modelsGroup = await screen.findByRole("group", { name: /models/i });

    await within(modelsGroup).findByRole("checkbox", { name: /^claude-sonnet-5-5(\s|$)/ });
    const initial = readInitialPickerState(modelsGroup);
    const tickAndAdd = await tickGptAndAddExisting(modelsGroup);
    const preservedTicks = await refreshAfterAgentUpdate(dir, modelsGroup);
    const planChecks = await checkPlanBeforeAndAfterSave();

    expect({ initial, tickAndAdd, preservedTicks, planChecks }).toEqual({
      initial: {
        sonnetChecked: true,
        gptChecked: false,
        geminiDisabled: true,
        hasGeminiReason: true,
        hasAgentsModelMark: true,
        hasPrice: true,
        hasMissingPriceLabel: true,
        sixCells: true,
      },
      tickAndAdd: { twelveCellsAfterTick: true, gptCountAfterAdd: 1, gptCheckedAfterAdd: true },
      preservedTicks: { sonnetChecked: true, gptChecked: true, freshChecked: false },
      planChecks: { unsavedNotice: true, missingPricePlanWarning: true },
    });
  });

  it("saves ticked arms with effort while keeping untouched fields, and reports pick at least one model when all are unticked", async () => {
    const collectionFiles = collectionWithAgentModels();
    const dir = collectionOnDisk(collectionFiles);
    const repo = createGitSubjectRepo();
    const experimentFile = writeExperimentFile(dir, { id: "alpha", ...repo, replicates: 1, arms: [{ model: "claude-sonnet-5-5" }] });
    const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;
    const ranking = { weights: { quality: 6, cost: 2, time: 2 } };

    writeFileSync(experimentFile, JSON.stringify({ ...stored, parallel: 2, budget_usd: 42, ranking, judge: { model: "claude-opus-5-5" } }, null, 2));

    await openPage(collectionFiles, { dir, runEnv: cliRunEnv() });
    await userEvent.click(await screen.findByText("alpha"));

    const modelsGroup = await screen.findByRole("group", { name: /models/i });
    const initiallyDisabled = (screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement).disabled;
    const { saved, sonnetBox, gptBox } = await editEffortAndSave(modelsGroup, experimentFile);

    await userEvent.click(sonnetBox);
    await userEvent.click(gptBox);
    const problems = (await screen.findByRole("list", { name: "Problems" })).textContent;

    expect({
      initiallyDisabled,
      savedArmCount: Array.isArray(saved["arms"]) ? saved["arms"].length : 0,
      savedArms: saved["arms"],
      parallel: saved["parallel"],
      budgetUsd: saved["budget_usd"],
      ranking: saved["ranking"],
      judge: saved["judge"],
      problems,
    }).toEqual({
      initiallyDisabled: true,
      savedArmCount: 2,
      savedArms: expect.arrayContaining([{ model: "claude-sonnet-5-5", effort: "high" }, { model: "gpt-a" }]),
      parallel: 2,
      budgetUsd: 42,
      ranking,
      judge: { model: "claude-opus-5-5" },
      problems: expect.stringContaining("pick at least one model"),
    });
  });
});
