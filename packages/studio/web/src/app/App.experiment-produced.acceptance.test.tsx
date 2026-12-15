// @vitest-environment jsdom
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { isolatedCellEnv, NEWLINE } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

async function openFinishedCellOnPlan(draftLines: string[]): Promise<void> {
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

  scratches.push(dir);
  delete (stored["subject"] as Record<string, unknown>)["setup"];
  writeFileSync(experimentFile, JSON.stringify(stored, null, 2));
  await openPage(EXPERIMENTS_COLLECTION, { dir, runEnv: agentEnv(draftLines) });
  await userEvent.click(await screen.findByText("alpha"));
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));
  const row = await screen.findByRole("row", { name: /t-1/ });

  await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
  await userEvent.click(await within(row).findByRole("button", { name: /done:\s*success/i }));
}

function agentEnv(draftLines: string[]): Record<string, string> {
  const resultLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const env = isolatedCellEnv(scratches, "");
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    ...draftLines,
    `printf '%s\\n' '${resultLine}'`,
    "",
  ].join(NEWLINE);

  writeFileSync(`${env.scratch}/bin/claude`, script, { mode: 0o755 });

  return env.runEnv;
}

const WRITES_DRAFT = ["printf '# Retry notes' > draft.md"];
const WRITES_NOTHING: string[] = [];

describe("App experiment cell shows the files its station produced", () => {
  it("shows a Produced section with draft.md and '# Retry notes' on the Plan tab when the write cell wrote it", async () => {
    await openFinishedCellOnPlan(WRITES_DRAFT);

    const produced = await screen.findByRole("region", { name: "Produced" });

    expect(produced.textContent).toEqual(expect.stringMatching(/draft\.md[^]*# Retry notes/));
  });

  it("shows 'draft.md: not written' on the Plan tab when the cell wrote no draft.md", async () => {
    await openFinishedCellOnPlan(WRITES_NOTHING);

    expect((await screen.findByRole("region", { name: "Produced" })).textContent).toContain("draft.md: not written");
  });

  it("shows the same Produced section in the opened cell of the Results tab", async () => {
    await openFinishedCellOnPlan(WRITES_DRAFT);
    await userEvent.click(screen.getByRole("tab", { name: /^results$/i }));
    const panel = within(await screen.findByRole("tabpanel", { name: /^results$/i }));

    await userEvent.click(await panel.findByRole("button", { name: "t-1" }));

    expect((await panel.findByRole("region", { name: "Produced" })).textContent).toEqual(expect.stringMatching(/draft\.md[^]*# Retry notes/));
  });
});
