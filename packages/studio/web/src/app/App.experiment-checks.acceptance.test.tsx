// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { isolatedCellEnv, NEWLINE } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function createRepoWithSetup(): { repoPath: string; commitSha: string } {
  const repoPath = mkdtempSync(join(tmpdir(), "floor-exp-ui-checks-"));

  scratches.push(repoPath);
  execFileSync("git", ["-C", repoPath, "init", "-q"]);
  writeFileSync(join(repoPath, "setup.sh"), `exit 0${NEWLINE}`);
  execFileSync("git", ["-C", repoPath, "add", "setup.sh"]);
  execFileSync("git", ["-C", repoPath, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "seed"]);
  const commitSha = execFileSync("git", ["-C", repoPath, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

  return { repoPath, commitSha };
}

function checksCliEnv(): Record<string, string> {
  const okLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const env = isolatedCellEnv(scratches, "");
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    `printf 'draft%s' '${NEWLINE}' > draft.md`,
    'case "$*" in',
    `  *claude-sonnet-5-5*) printf 'exit 1%s' '${NEWLINE}' > repo/setup.sh; printf '%s%s' '${okLine}' '${NEWLINE}' ;;`,
    `  *) printf '%s%s' '${okLine}' '${NEWLINE}' ;;`,
    "esac",
    "",
  ].join(NEWLINE);

  writeFileSync(`${env.scratch}/bin/claude`, script, { mode: 0o755 });

  return env.runEnv;
}

function writeExperimentWithSubject(dir: string, id: string, seed: { repoPath: string; commitSha: string; arms: { model: string }[]; setup?: string; checks: { name: string; command: string }[] }) {
  const filePath = writeExperimentFile(dir, {
    id,
    repoPath: seed.repoPath,
    commitSha: seed.commitSha,
    replicates: 1,
    arms: seed.arms,
  });
  const stored = JSON.parse(readFileSync(filePath, "utf8")) as Record<string, unknown>;
  const subject: Record<string, unknown> = { repo: seed.repoPath, checks: seed.checks };

  if (seed.setup !== undefined) subject.setup = seed.setup;
  writeFileSync(filePath, JSON.stringify({ ...stored, subject }, null, 2));
}

async function runArmOnPlan(arm: string) {
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));
  const row = await screen.findByRole("row", { name: new RegExp(arm) });

  await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));

  return within(row).findByRole("button", { name: /done:\s*success/i });
}

async function checksColumnCell(arm: string): Promise<string | null> {
  await userEvent.click(screen.getByRole("tab", { name: /^results$/i }));
  const resultsPanel = within(await screen.findByRole("tabpanel", { name: /^results$/i }));
  const panel = within((await resultsPanel.findAllByRole("table")).at(-1) as HTMLElement);
  const headers = (await panel.findAllByRole("columnheader")).map((header) => header.textContent);
  const checksIndex = headers.indexOf("Checks");
  const row = await panel.findByRole("row", { name: new RegExp(arm) });
  const cells = within(row).getAllByRole("cell").map((cell) => cell.textContent);

  return checksIndex >= 0 ? (cells[checksIndex] ?? null) : null;
}

describe("App experiment checks column and cell details", () => {
  it("shows pass counts, install failed, and – in the Results Checks column, and lists each check with its tail when opening a cell", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const { repoPath, commitSha } = createRepoWithSetup();

    scratches.push(dir);
    writeExperimentWithSubject(dir, "with-checks", {
      repoPath,
      commitSha,
      arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }],
      setup: "sh setup.sh",
      checks: [
        { name: "check-lint", command: "echo lint-ok-tail" },
        { name: "check-unit", command: "echo unit-fail-tail >&2; exit 1" },
      ],
    });
    writeExperimentWithSubject(dir, "bare-checks", {
      repoPath,
      commitSha,
      arms: [{ model: "claude-haiku-5-5" }],
      checks: [],
    });

    await openPage(EXPERIMENTS_COLLECTION, { dir, runEnv: checksCliEnv() });

    await userEvent.click(await screen.findByText("with-checks"));
    const haikuDone = await runArmOnPlan("claude-haiku-5-5");

    await runArmOnPlan("claude-sonnet-5-5");
    await userEvent.click(haikuDone);

    const planPanel = within(await screen.findByRole("tabpanel", { name: /^plan$/i }));
    const openedChecks = {
      lintName: (await planPanel.findByText(/check-lint/)).textContent,
      lintTail: (await planPanel.findByText(/lint-ok-tail/)).textContent,
      unitName: (await planPanel.findByText(/check-unit/)).textContent,
      unitTail: (await planPanel.findByText(/unit-fail-tail/)).textContent,
    };
    const haikuChecksCol = await checksColumnCell("claude-haiku-5-5");
    const sonnetChecksCol = await checksColumnCell("claude-sonnet-5-5");

    await userEvent.click(await screen.findByText("bare-checks"));
    await runArmOnPlan("claude-haiku-5-5");
    const bareChecksCol = await checksColumnCell("claude-haiku-5-5");

    expect({ openedChecks, haikuChecksCol, sonnetChecksCol, bareChecksCol }).toEqual({
      openedChecks: {
        lintName: expect.stringContaining("check-lint"),
        lintTail: expect.stringContaining("lint-ok-tail"),
        unitName: expect.stringContaining("check-unit"),
        unitTail: expect.stringContaining("unit-fail-tail"),
      },
      haikuChecksCol: "1 of 2",
      sonnetChecksCol: "install failed",
      bareChecksCol: "–",
    });
  });
});
