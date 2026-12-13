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

describe("App experiment acceptance red/green", () => {
  it("checks tasks for start-red warnings while keeping Run working, and shows passed, failed, task not valid, and – in the Acceptance column of Results before and after reload", async () => {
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

    expect(await exerciseAcceptance()).toEqual({
      columnHeader: "Acceptance",
      warning: expect.stringMatching(/task t-invalid is not valid: its acceptance tests already pass at the start/i),
      falseWarnings: [],
      beforeReload: { pass: "passed", fail: "failed", invalid: "task not valid", none: "–" },
      afterReload: { pass: "passed", fail: "failed", invalid: "task not valid", none: "–" },
    });
  });
});

const LABELS = { pass: ["t-pass", "passed"], fail: ["t-fail", "failed"], invalid: ["t-invalid", "task not valid"], none: ["t-none", "–"] } as const;

async function exerciseAcceptance() {
  const checked = await runAllOnPlan();

  await openAlphaTab("Results");
  const columnHeader = (await screen.findByRole("columnheader", { name: "Acceptance" })).textContent;
  const beforeReload = await shownLabels();

  reloadPage();
  await openAlphaTab("Results");

  return { ...checked, columnHeader, beforeReload, afterReload: await shownLabels() };
}

async function runAllOnPlan() {
  await openAlphaTab("Plan");
  const checked = await checkTasks();

  for (const [task] of Object.values(LABELS)) await runRow(task);

  return checked;
}

async function checkTasks() {
  await userEvent.click(await screen.findByRole("button", { name: /^check tasks$/i }));
  const warning = (await screen.findByText(/task t-invalid is not valid: its acceptance tests already pass at the start/i)).textContent;
  const falseWarnings = ["t-pass", "t-fail", "t-none"].filter((id) => Boolean(screen.queryByText(new RegExp(`task ${id} is not valid`, "i"))));

  return { warning, falseWarnings };
}

async function openAlphaTab(name: string) {
  await userEvent.click(await screen.findByRole("link", { name: /^alpha/ }));
  await userEvent.click(await screen.findByRole("tab", { name }));
}

async function runRow(task: string) {
  const row = await screen.findByRole("row", { name: new RegExp(task) });

  await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
  await within(row).findByText(/done:\s*success/i);
}

async function shownLabels(): Promise<Record<string, string | null>> {
  const shown = Object.entries(LABELS).map(async ([key, [task, label]]) => {
    const row = await screen.findByRole("row", { name: new RegExp(task) });

    return [key, (await within(row).findAllByText(label)).at(-1)?.textContent ?? null] as const;
  });

  return Object.fromEntries(await Promise.all(shown));
}
