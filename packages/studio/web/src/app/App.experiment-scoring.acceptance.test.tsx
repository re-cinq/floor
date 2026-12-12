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

function scoringUiCollection() {
  return EXPERIMENTS_COLLECTION.map((file) =>
    file.path === "review-loop/assembly-line.yaml" ? { ...file, text: file.text.replace("outcomes: [success]", "outcomes: [success, changes_requested]") } : file,
  );
}

function createSubjectWithReference(): { repoPath: string; commitSha: string; referenceSha: string } {
  const repoPath = mkdtempSync(join(tmpdir(), "floor-exp-ui-score-"));

  scratches.push(repoPath);
  execFileSync("git", ["-C", repoPath, "init", "-q"]);
  writeFileSync(join(repoPath, "a.txt"), `a0${NEWLINE}`);
  writeFileSync(join(repoPath, "b.txt"), `b0${NEWLINE}`);
  writeFileSync(join(repoPath, "c.txt"), `c0${NEWLINE}`);
  execFileSync("git", ["-C", repoPath, "add", "a.txt", "b.txt", "c.txt"]);
  execFileSync("git", ["-C", repoPath, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "seed"]);
  execFileSync("git", ["-C", repoPath, "checkout", "-q", "-b", "ref"]);
  writeFileSync(join(repoPath, "b.txt"), `b-ref${NEWLINE}`);
  writeFileSync(join(repoPath, "c.txt"), `c-ref${NEWLINE}`);
  execFileSync("git", ["-C", repoPath, "add", "b.txt", "c.txt"]);
  execFileSync("git", ["-C", repoPath, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "reference"]);
  const referenceSha = execFileSync("git", ["-C", repoPath, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

  execFileSync("git", ["-C", repoPath, "checkout", "-q", "-"]);
  const commitSha = execFileSync("git", ["-C", repoPath, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

  return { repoPath, commitSha, referenceSha };
}

function scoringCliEnv(): Record<string, string> {
  const haikuLine = JSON.stringify({ type: "result", result: ["Requested changes.", "LORE_NODE_RESULT: changes_requested"].join(NEWLINE) });
  const sonnetLine = JSON.stringify({ type: "result", result: ["Succeeded.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const env = isolatedCellEnv(scratches, "");
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    `printf 'draft%s' '${NEWLINE}' > draft.md`,
    'case "$*" in',
    `  *claude-haiku-5-5*) printf 'a0%sa1%s' '${NEWLINE}' '${NEWLINE}' > repo/a.txt; printf 'b1%s' '${NEWLINE}' > repo/b.txt; printf 'c0%sc1%s' '${NEWLINE}' '${NEWLINE}' > repo/c.txt; printf '%s%s' '${haikuLine}' '${NEWLINE}' ;;`,
    `  *) printf '%s%s' '${sonnetLine}' '${NEWLINE}' ;;`,
    "esac",
    "",
  ].join(NEWLINE);

  writeFileSync(`${env.scratch}/bin/claude`, script, { mode: 0o755 });

  return env.runEnv;
}

describe("App experiment Plan tab reference diff and expected outcome", () => {
  it("shows Outcome and Files columns in Results and opens a Diff section with the patch text when clicking a finished cell", async () => {
    const collection = scoringUiCollection();
    const dir = collectionOnDisk(collection);
    const { repoPath, commitSha, referenceSha } = createSubjectWithReference();
    const experimentFile = writeExperimentFile(dir, {
      id: "alpha",
      repoPath,
      commitSha,
      replicates: 1,
      arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }],
      tasks: [
        { id: "t-1", startSha: commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
        { id: "t-2", startSha: commitSha, needs: { ticket: { file: "tasks/t-2.md" }, repo: { git: "subject" } } },
      ],
    });
    const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;
    const subject = stored["subject"] as Record<string, unknown>;
    const tasks = stored["tasks"] as Record<string, unknown>[];

    scratches.push(dir);
    delete subject["setup"];
    tasks[0] = { ...tasks[0], reference_sha: referenceSha, expected_outcome: "changes_requested" };
    writeFileSync(experimentFile, JSON.stringify(stored, null, 2));

    await openPage(collection, { dir, runEnv: scoringCliEnv() });
    await userEvent.click(await screen.findByText("alpha"));
    await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));

    const haikuRow = await screen.findByRole("row", { name: /t-1.*claude-haiku-5-5/ });
    const sonnetRow = await screen.findByRole("row", { name: /t-1.*claude-sonnet-5-5/ });
    const noRefRow = await screen.findByRole("row", { name: /t-2.*claude-haiku-5-5/ });

    await userEvent.click(within(haikuRow).getByRole("button", { name: /^run$/i }));
    const haikuDone = await within(haikuRow).findByRole("button", { name: /done:\s*changes_requested/i });

    await userEvent.click(within(sonnetRow).getByRole("button", { name: /^run$/i }));
    await within(sonnetRow).findByRole("button", { name: /done:\s*success/i });

    await userEvent.click(within(noRefRow).getByRole("button", { name: /^run$/i }));
    await within(noRefRow).findByRole("button", { name: /done:\s*changes_requested/i });

    await userEvent.click(haikuDone);
    const outcomeHeader = await screen.findByRole("columnheader", { name: /^outcome$/i });
    const filesHeader = await screen.findByRole("columnheader", { name: /^files$/i });
    const diffSection = await screen.findByRole("region", { name: /diff/i });
    const headers = screen.getAllByRole("columnheader");
    const filesColumnIndex = headers.indexOf(filesHeader);
    const noRefFilesCell = within(noRefRow).getAllByRole("cell")[filesColumnIndex];

    expect({
      hasHeaders: Boolean(outcomeHeader) && Boolean(filesHeader),
      haikuOutcome: within(haikuRow).getByText("changes_requested, as expected").textContent,
      haikuFilesPercent: within(haikuRow).getByText("67% of the reference's files").textContent,
      haikuFilesCounts: within(haikuRow).getByText("+3 -1").textContent,
      sonnetOutcome: within(sonnetRow).getByText("success, expected changes_requested").textContent,
      noRefFilesText: noRefFilesCell.textContent,
      diffHasHeader: diffSection.textContent,
      diffHasAddedLine: diffSection.textContent,
    }).toEqual({
      hasHeaders: true,
      haikuOutcome: "changes_requested, as expected",
      haikuFilesPercent: "67% of the reference's files",
      haikuFilesCounts: "+3 -1",
      sonnetOutcome: "success, expected changes_requested",
      noRefFilesText: "–",
      diffHasHeader: expect.stringContaining("diff --git"),
      diffHasAddedLine: expect.stringContaining("+a1"),
    });
  });
});
