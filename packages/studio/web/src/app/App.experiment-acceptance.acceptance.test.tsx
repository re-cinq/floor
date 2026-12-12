// @vitest-environment jsdom
import { rmSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAcceptanceClaudeEnv, createAcceptanceRepo, writeAcceptanceExperiment } from "../../../src/backend/experiment-acceptance.fixtures";
import { cellCollectionFiles } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage, reloadPage } from "./app-page.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("App experiment Plan tab acceptance red/green", () => {
  it("checks tasks for start-red warnings while keeping Run working, and shows passed, failed, task not valid, and – in the Acceptance column before and after reload", async () => {
    const { repo, startSha, refSha } = createAcceptanceRepo(scratches);
    const { runEnv, acceptanceCommand } = createAcceptanceClaudeEnv(scratches, refSha);
    const dir = collectionOnDisk(cellCollectionFiles());

    scratches.push(dir);
    writeAcceptanceExperiment(dir, "alpha", {
      repo,
      acceptanceCommand,
      tasks: [
        { id: "t-pass", startSha, note: "fix", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] },
        { id: "t-fail", startSha, note: "noop", referenceSha: refSha, acceptance: ["test/red-then-green.cjs"] },
        { id: "t-invalid", startSha, note: "noop", referenceSha: refSha, acceptance: ["test/always-green.cjs"] },
        { id: "t-none", startSha, note: "noop" },
      ],
    });

    await openPage(cellCollectionFiles(), { dir, runEnv });

    expect(await exercisePlanAcceptance()).toEqual({
      columnHeader: "Acceptance",
      warning: expect.stringMatching(/task t-invalid is not valid: its acceptance tests already pass at the start/i),
      falseWarnings: [],
      beforeReload: { pass: "passed", fail: "failed", invalid: "task not valid", none: "–" },
      afterReload: { pass: "passed", fail: "failed", invalid: "task not valid", none: "–" },
    });
  });
});

async function exercisePlanAcceptance() {
  const checked = await checkTasksAndHeader();
  const beforeReload = {
    pass: await runRowAndReadAcceptance("t-pass", "passed"),
    fail: await runRowAndReadAcceptance("t-fail", "failed"),
    invalid: await runRowAndReadAcceptance("t-invalid", "task not valid"),
    none: await runRowAndReadAcceptance("t-none", "–"),
  };

  reloadPage();
  await openAlphaPlan();

  const afterReload = {
    pass: await readReloadedAcceptance("t-pass", "passed"),
    fail: await readReloadedAcceptance("t-fail", "failed"),
    invalid: await readReloadedAcceptance("t-invalid", "task not valid"),
    none: await readReloadedAcceptance("t-none", "–"),
  };

  return { ...checked, beforeReload, afterReload };
}

async function checkTasksAndHeader() {
  await openAlphaPlan();
  const columnHeader = (await screen.findByRole("columnheader", { name: /^acceptance$/i })).textContent;

  await userEvent.click(await screen.findByRole("button", { name: /^check tasks$/i }));
  const warning = (await screen.findByText(/task t-invalid is not valid: its acceptance tests already pass at the start/i)).textContent;
  const falseWarnings = ["t-pass", "t-fail", "t-none"].filter((id) => Boolean(screen.queryByText(new RegExp(`task ${id} is not valid`, "i"))));

  return { columnHeader, warning, falseWarnings };
}

async function openAlphaPlan() {
  await userEvent.click(await screen.findByText("alpha"));
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));
}

async function runRowAndReadAcceptance(taskId: string, expectedLabel: string): Promise<string | null> {
  const row = await screen.findByRole("row", { name: new RegExp(taskId) });

  await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
  await within(row).findByText(/done:\s*success/i);

  return (await within(row).findByText(expectedLabel)).textContent;
}

async function readReloadedAcceptance(taskId: string, expectedLabel: string): Promise<string | null> {
  const row = await screen.findByRole("row", { name: new RegExp(taskId) });

  await within(row).findByText(/done:\s*success/i);

  return (await within(row).findByText(expectedLabel)).textContent;
}
