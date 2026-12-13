// @vitest-environment jsdom
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { agentMarkdown } from "../../../src/backend/collection-view.fixtures";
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

function experimentUiEnv(): { releasePath: string; failOncePath: string; runEnv: Record<string, string> } {
  const assistantLine = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Cell run output." }] } });
  const resultLine = JSON.stringify({ type: "result", total_cost_usd: 0.25, result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const env = isolatedCellEnv(scratches, "");
  const countFile = `${env.scratch}/count`;
  const releasePath = `${env.scratch}/release`;
  const failOncePath = `${env.scratch}/fail-once`;

  writeFileSync(
    `${env.scratch}/bin/claude`,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
      `COUNT=$(cat '${countFile}' 2>/dev/null || echo 0)`,
      "COUNT=$((COUNT + 1))",
      `echo "$COUNT" > '${countFile}'`,
      `if [ "$COUNT" -eq 2 ]; then while [ ! -f '${releasePath}' ]; do sleep 0.05; done; fi`,
      `if [ -f '${failOncePath}' ]; then rm -f '${failOncePath}'; echo "rate limit" >&2; exit 1; fi`,
      `printf '%s%s' '${assistantLine}' '${NEWLINE}'`,
      `printf '%s%s' '${resultLine}' '${NEWLINE}'`,
      "",
    ].join(NEWLINE),
    { mode: 0o755 },
  );

  return { releasePath, failOncePath, runEnv: env.runEnv };
}

function seedPriorHaikuCell(dir: string, repoPath: string, commitSha: string): void {
  writeExperimentFile(dir, {
    id: "prior",
    repoPath,
    commitSha,
    replicates: 1,
    arms: [{ model: "claude-haiku-5-5" }],
    tasks: [{ id: "t-1", startSha: commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } }],
  });
  const folder = join(dir, "experiments", "prior", "cells", "old-ver", "t-1", "claude-haiku-5-5", "rep-1");

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({
      task: "t-1",
      arm: "claude-haiku-5-5",
      replicate: 1,
      permission: "acceptEdits",
      fingerprint: { station_version: "old-ver", prompt_sha256: "a", model: "claude-haiku-5-5", cli_version: "2.1.0", start_sha: commitSha },
      state: "done",
      outcome: "success",
      cost_usd: 0.25,
      produced: [],
      exit_code: 0,
      wall_ms: 10,
      started_at: "2026-12-12T00:00:00.000Z",
    }),
  );
}

async function openAlphaPlanTab(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByText("alpha"));
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));

  return screen.findByRole("tabpanel", { name: /^plan$/i });
}

async function startAndReloadWhileRunning(panel: HTMLElement) {
  const summary = await readInitialPlanSummary(panel);

  await userEvent.click(await within(panel).findByRole("button", { name: /^start$/i }));
  const running = await waitRunningAndReload(panel);

  return { reloadedPanel: running.reloadedPanel, initial: { ...summary, cancelText: running.cancelText, reloadSnapshot: running.reloadSnapshot } };
}

async function readInitialPlanSummary(panel: HTMLElement) {
  return {
    estimateText: (await within(panel).findByText(/Estimate: about \$0\.50?, at most \$10/i)).textContent,
    initialWaiting: within(panel).getAllByText(/^waiting$/i).length,
    namesUnestimated: panel.textContent.includes("claude-sonnet-5-5"),
  };
}

async function waitRunningAndReload(panel: HTMLElement) {
  const cancelText = (await within(panel).findByRole("button", { name: /^cancel$/i })).textContent;

  await within(panel).findByText(/^done\b/i);
  await within(panel).findByText(/^running$/i);

  reloadPage();
  const reloadedPanel = await openAlphaPlanTab();

  await within(reloadedPanel).findByRole("button", { name: /^cancel$/i });

  return {
    reloadedPanel,
    cancelText,
    reloadSnapshot: {
      done: within(reloadedPanel).getAllByText(/^done\b/i).length,
      running: within(reloadedPanel).getAllByText(/^running$/i).length,
      waiting: within(reloadedPanel).getAllByText(/^waiting$/i).length,
    },
  };
}

async function cancelRerunAndCheckVersion(reloadedPanel: HTMLElement, dir: string, failOncePath: string, releasePath: string) {
  await userEvent.click(await within(reloadedPanel).findByRole("button", { name: /^cancel$/i }));
  const resumeButton = await within(reloadedPanel).findByRole("button", { name: /^resume$/i });

  writeFileSync(failOncePath, "1");
  writeFileSync(releasePath, "go");
  await userEvent.click(resumeButton);
  const rerun = await rerunErrorsAndReadCounts(reloadedPanel);

  await userEvent.click(within(reloadedPanel).getAllByText(/^done\b/i)[0]!);
  const transcript = (await screen.findByRole("region", { name: "Transcript" })).textContent;

  writeFileSync(join(dir, "review-loop", "agents", "draft-writer.md"), agentMarkdown("Draft {ticket} carefully."));
  const versionAction = (await within(reloadedPanel).findByRole("button", { name: /^run on current version$/i })).textContent;

  return { ...rerun, transcript, versionAction };
}

async function rerunErrorsAndReadCounts(reloadedPanel: HTMLElement) {
  const rerunErrorsButton = await within(reloadedPanel).findByRole("button", { name: /^rerun errors$/i });
  const doneBeforeRerun = within(reloadedPanel).getAllByText(/^done\b/i).length;

  await userEvent.click(rerunErrorsButton);
  await screen.findByText(/4\s*(\/|of)\s*4/i);

  return { doneBeforeRerun, doneAfterRerun: within(reloadedPanel).getAllByText(/^done\b/i).length };
}

describe("App experiment Plan tab full run", () => {
  it("runs all cells from Start, turns into Cancel, survives reload while running, resumes, reruns errors, opens transcript, and switches to Run on current version", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();
    const experimentFile = writeExperimentFile(dir, {
      id: "alpha",
      ...repo,
      replicates: 2,
      arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }],
      tasks: [{ id: "t-1", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } }],
    });
    const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;
    const subject = stored["subject"] as Record<string, unknown>;

    scratches.push(dir);
    delete subject["setup"];
    writeFileSync(experimentFile, JSON.stringify(stored, null, 2));
    seedPriorHaikuCell(dir, repo.repoPath, repo.commitSha);

    const { releasePath, failOncePath, runEnv } = experimentUiEnv();

    await openPage(EXPERIMENTS_COLLECTION, { dir, runEnv, watchDebounceMs: 10 });
    const { reloadedPanel, initial } = await startAndReloadWhileRunning(await openAlphaPlanTab());
    const after = await cancelRerunAndCheckVersion(reloadedPanel, dir, failOncePath, releasePath);

    expect({ ...initial, ...after }).toEqual({
      estimateText: expect.stringMatching(/Estimate: about \$0\.50?, at most \$10/i),
      initialWaiting: 4,
      namesUnestimated: true,
      cancelText: "Cancel",
      reloadSnapshot: { done: 1, running: 1, waiting: 2 },
      doneBeforeRerun: 3,
      doneAfterRerun: 4,
      transcript: expect.stringContaining("Cell run output."),
      versionAction: "Run on current version",
    });
  });
});
