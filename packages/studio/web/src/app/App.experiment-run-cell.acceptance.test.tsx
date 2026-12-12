// @vitest-environment jsdom
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { isolatedCellEnv, NEWLINE } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage, reloadPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function cellUiEnv(): { releasePath: string; runEnv: Record<string, string> } {
  const assistantLine = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Cell run output." }] } });
  const resultLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const env = isolatedCellEnv(scratches, "");
  const releasePath = `${env.scratch}/release`;
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    `while [ ! -f '${releasePath}' ]; do sleep 0.05; done`,
    `printf '%s\\n' '${assistantLine}'`,
    `printf '%s\\n' '${resultLine}'`,
    "",
  ].join(NEWLINE);

  writeFileSync(`${env.scratch}/bin/claude`, script, { mode: 0o755 });

  return { releasePath, runEnv: env.runEnv };
}

async function openAlphaPlanTab() {
  await userEvent.click(await screen.findByText("alpha"));
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));
}

async function runCellThroughPlanTab(releasePath: string) {
  const row = await screen.findByRole("row", { name: /t-1/ });
  const runButton = within(row).getByRole("button", { name: /^run$/i }) as HTMLButtonElement;
  const before = await readBeforeState(row, runButton);
  const after = await finishCellRun(row, runButton, releasePath);

  return { before, ...after };
}

async function readBeforeState(row: HTMLElement, runButton: HTMLButtonElement) {
  const permissionSelect = (await screen.findByRole("combobox", { name: /permission/i })) as HTMLSelectElement;

  return {
    permission: permissionSelect.value,
    state: within(row).getByText(/not run/i).textContent,
    enabled: !runButton.disabled,
  };
}

async function finishCellRun(row: HTMLElement, runButton: HTMLButtonElement, releasePath: string) {
  await userEvent.click(runButton);
  const running = { state: (await within(row).findByText(/running/i)).textContent, enabled: !runButton.disabled };

  writeFileSync(releasePath, "go");
  const doneNode = await within(row).findByText(/done:\s*success/i);
  const finished = { state: doneNode.textContent, enabled: !runButton.disabled };

  await userEvent.click(doneNode);

  return { running, finished, transcriptBeforeReload: (await screen.findByRole("region", { name: "Transcript" })).textContent };
}

describe("App experiment Plan tab cell execution", () => {
  it("runs a cell from the Plan tab, shows running then done: success with Run disabled, opens the transcript on row click, and restores state on reload", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();
    const experimentFile = writeExperimentFile(dir, {
      id: "alpha",
      ...repo,
      replicates: 1,
      arms: [{ model: "claude-haiku-5-5" }],
      tasks: [{ id: "t-1", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } }],
    });
    const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;
    const subject = stored["subject"] as Record<string, unknown>;

    scratches.push(dir);
    delete subject["setup"];
    writeFileSync(experimentFile, JSON.stringify(stored, null, 2));

    const { releasePath, runEnv } = cellUiEnv();

    await openPage(EXPERIMENTS_COLLECTION, { dir, runEnv });
    await openAlphaPlanTab();
    const firstVisit = await runCellThroughPlanTab(releasePath);

    reloadPage();
    await openAlphaPlanTab();
    const reloadedRow = await screen.findByRole("row", { name: /t-1/ });

    await userEvent.click(await within(reloadedRow).findByText(/done:\s*success/i));
    const transcriptAfterReload = (await screen.findByRole("region", { name: "Transcript" })).textContent;

    expect({ ...firstVisit, transcriptAfterReload }).toEqual({
      before: { permission: "acceptEdits", state: expect.stringMatching(/not run/i), enabled: true },
      running: { state: expect.stringMatching(/running/i), enabled: false },
      finished: { state: expect.stringMatching(/done:\s*success/i), enabled: false },
      transcriptBeforeReload: expect.stringContaining("Cell run output."),
      transcriptAfterReload: expect.stringContaining("Cell run output."),
    });
  });
});
