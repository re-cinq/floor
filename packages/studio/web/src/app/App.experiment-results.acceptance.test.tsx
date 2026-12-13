// @vitest-environment jsdom
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { agentMarkdown } from "../../../src/backend/collection-view.fixtures";
import { CELL_LINE_YAML, cellCollectionFiles, isolatedCellEnv, NEWLINE } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage, reloadPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];
const OLDER_STATUS = "These results are for an older version of work. The station has changed since.";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  vi.unstubAllEnvs();
  scratches.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
});

function resultsUiEnv(): Record<string, string> {
  const haikuResult = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const sonnetResult = JSON.stringify({ type: "result", total_cost_usd: 0.05, result: ["Not fixed.", "LORE_NODE_RESULT: failed"].join(NEWLINE) });
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    'case "$*" in',
    `  *claude-sonnet-5-5*) printf '%s%s' '${sonnetResult}' '${NEWLINE}' ;;`,
    `  *) printf '%s%s' '${haikuResult}' '${NEWLINE}' ;;`,
    "esac",
    "",
  ].join(NEWLINE);

  return isolatedCellEnv(scratches, script).runEnv;
}

function createResultsExperiment(files = cellCollectionFiles(), arms = [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }]) {
  const dir = collectionOnDisk(files);
  const { repoPath, commitSha } = createGitSubjectRepo();
  const experimentFile = writeExperimentFile(dir, {
    id: "alpha",
    line: "flow",
    station: "work",
    repoPath,
    commitSha,
    replicates: 2,
    arms,
    tasks: [{ id: "t-1", startSha: commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "hello" } } }],
  });
  const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;
  const subject = stored["subject"] as Record<string, unknown>;

  scratches.push(dir);
  delete subject["setup"];
  writeFileSync(experimentFile, JSON.stringify(stored, null, 2));

  return { dir, files };
}

async function openTab(name: "Plan" | "Results"): Promise<HTMLElement> {
  const tab = await screen.findByRole("tab", { name: new RegExp(`^${name}$`, "i") });

  if (tab.getAttribute("aria-selected") !== "true") await userEvent.click(tab);

  return screen.findByRole("tabpanel", { name: new RegExp(`^${name}$`, "i") });
}

async function runModelReplicates(model: string) {
  await openTab("Plan");
  const rows = await screen.findAllByRole("row", { name: new RegExp(model) });

  for (const row of rows) {
    await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
    await within(row).findByText(/(done|error):/i);
  }
}

async function waitUntil(condition: () => boolean, reason: string) {
  await waitFor(() => {
    if (!condition()) throw new Error(reason);
  });
}

async function readResultsSummary(panel: HTMLElement) {
  const versionSelect = (await within(panel).findByRole("combobox", { name: /version/i })) as HTMLSelectElement;
  const cellsTable = (await within(panel).findAllByRole("table")).at(-1) as HTMLElement;
  const rows = within(cellsTable).getAllByRole("row").slice(1);

  return {
    selectedVersion: versionSelect.value,
    options: Array.from(versionSelect.options).map((option) => option.textContent),
    statusLine: within(panel).queryByText(/older version of work/i)?.textContent ?? null,
    rows: rows.map((row) => Array.from(within(row).getAllByRole("cell")).map((cell) => cell.textContent)),
  };
}

async function runAndCheckEmptyAndFirstVersion(dir: string) {
  return { ...(await readEmptyResultsTab()), ...(await runFirstAndEdit(dir)) };
}

async function readEmptyResultsTab() {
  const tabNames = screen.getAllByRole("tab").map((tab) => tab.textContent);
  const emptyPanel = await openTab("Results");

  return {
    tabNames,
    emptyText: emptyPanel.textContent,
    emptyPicker: within(emptyPanel).queryByRole("combobox", { name: /version/i }),
  };
}

async function runFirstAndEdit(dir: string) {
  await runModelReplicates("claude-haiku-5-5");
  const firstPanel = await openTab("Results");
  const afterFirstRun = await readResultsSummary(firstPanel);

  writeFileSync(join(dir, "flow/agents/polisher.md"), agentMarkdown("Polish {draft} twice.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)));
  await waitUntil(() => within(firstPanel).queryByText(/older version of work/i) === null, "unexpected older-version status after unrelated edit");

  writeFileSync(join(dir, "flow/agents/worker.md"), agentMarkdown("Work carefully on {ticket} in {repo} with {note}.", ["model: claude-sonnet-5-5", ""].join(NEWLINE)));
  const olderStatus = await within(firstPanel).findByText(OLDER_STATUS);

  return { afterFirstRun, olderStatus: olderStatus.textContent };
}

async function runSecondAndSwitchVersion(firstVersion: string) {
  await runModelReplicates("claude-sonnet-5-5");
  const secondPanel = await openTab("Results");
  const select = (await within(secondPanel).findByRole("combobox", { name: /version/i })) as HTMLSelectElement;

  await waitUntil(() => select.options.length === 2, "expected two versions in Version select");
  const afterSecondRun = await readResultsSummary(secondPanel);

  await userEvent.selectOptions(select, firstVersion);
  await within(secondPanel).findByText(OLDER_STATUS);

  return {
    afterSecondRun,
    afterSwitchingBack: await readResultsSummary(secondPanel),
    urlVersion: new URLSearchParams(window.location.hash.replace(/^#/, "")).get("version"),
    afterReload: await reloadAndReadResults(firstVersion),
  };
}

async function reloadAndReadResults(firstVersion: string) {
  reloadPage();
  const reloadedPanel = await openTab("Results");
  const reloadedSelect = (await within(reloadedPanel).findByRole("combobox", { name: /version/i })) as HTMLSelectElement;

  await waitUntil(() => reloadedSelect.value === firstVersion, "selected version did not survive reload");

  return readResultsSummary(reloadedPanel);
}

describe("App experiment Results tab", () => {
  it("shows No results yet when empty, tracks current vs older status line, switches versions in the URL, and restores on reload", async () => {
    const { dir, files } = createResultsExperiment();

    await openPage(files, { dir, runEnv: resultsUiEnv(), watchDebounceMs: 10 });
    await userEvent.click(await screen.findByText("alpha"));
    const first = await runAndCheckEmptyAndFirstVersion(dir);
    const firstVersion = first.afterFirstRun.selectedVersion;
    const second = await runSecondAndSwitchVersion(firstVersion);
    const secondVersion = second.afterSecondRun.selectedVersion;

    expect({ ...first, ...second }).toEqual({
      tabNames: ["Edit", "Plan", "Results"],
      emptyText: expect.stringContaining("No results yet"),
      emptyPicker: null,
      afterFirstRun: {
        selectedVersion: firstVersion,
        options: [expect.stringMatching(new RegExp(`^${firstVersion} · 2 cells · .+ [(]current[)]$`))],
        statusLine: null,
        rows: [
          expect.arrayContaining(["t-1", "claude-haiku-5-5", "1", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
          expect.arrayContaining(["t-1", "claude-haiku-5-5", "2", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
        ],
      },
      olderStatus: OLDER_STATUS,
      afterSecondRun: {
        selectedVersion: secondVersion,
        options: [
          expect.stringMatching(new RegExp(`^${secondVersion} · 2 cells · .+ [(]current[)]$`)),
          expect.stringMatching(new RegExp(`^${firstVersion} · 2 cells · (?!.*[(]current[)])`)),
        ],
        statusLine: null,
        rows: [
          expect.arrayContaining(["t-1", "claude-sonnet-5-5", "1", expect.stringMatching(/failed/i), expect.stringMatching(/0[.]05/), expect.stringMatching(/^\d+[.]\ds$/)]),
          expect.arrayContaining(["t-1", "claude-sonnet-5-5", "2", expect.stringMatching(/failed/i), expect.stringMatching(/0[.]05/), expect.stringMatching(/^\d+[.]\ds$/)]),
        ],
      },
      afterSwitchingBack: {
        selectedVersion: firstVersion,
        options: [
          expect.stringMatching(new RegExp(`^${secondVersion} · 2 cells · .+ [(]current[)]$`)),
          expect.stringMatching(new RegExp(`^${firstVersion} · 2 cells · (?!.*[(]current[)])`)),
        ],
        statusLine: OLDER_STATUS,
        rows: [
          expect.arrayContaining(["t-1", "claude-haiku-5-5", "1", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
          expect.arrayContaining(["t-1", "claude-haiku-5-5", "2", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
        ],
      },
      urlVersion: firstVersion,
      afterReload: {
        selectedVersion: firstVersion,
        options: [
          expect.stringMatching(new RegExp(`^${secondVersion} · 2 cells · .+ [(]current[)]$`)),
          expect.stringMatching(new RegExp(`^${firstVersion} · 2 cells · (?!.*[(]current[)])`)),
        ],
        statusLine: OLDER_STATUS,
        rows: [
          expect.arrayContaining(["t-1", "claude-haiku-5-5", "1", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
          expect.arrayContaining(["t-1", "claude-haiku-5-5", "2", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
        ],
      },
    });
  });

  it("shows old results when the experiment's line left the pack", async () => {
    const files = [
      ...cellCollectionFiles(),
      { path: "backup/assembly-line.yaml", text: CELL_LINE_YAML.replace("id: flow", "id: backup") },
      { path: "backup/agents/worker.md", text: agentMarkdown("Work {ticket} in {repo} with {note}.") },
      { path: "backup/agents/polisher.md", text: agentMarkdown("Polish {draft}.") },
    ];
    const { dir } = createResultsExperiment(files, [{ model: "claude-haiku-5-5" }]);

    await openPage(files, { dir, runEnv: resultsUiEnv(), watchDebounceMs: 10 });
    await userEvent.click(await screen.findByText("alpha"));
    await runModelReplicates("claude-haiku-5-5");

    rmSync(join(dir, "flow"), { recursive: true, force: true });
    await waitUntil(() => screen.queryByRole("link", { name: "flow" }) === null, "flow link did not leave sidebar");

    const resultsPanel = await openTab("Results");
    const summary = await readResultsSummary(resultsPanel);
    const [firstOption] = summary.options;

    expect({
      hasCurrentMarker: firstOption ? firstOption.includes("(current)") : false,
      rows: summary.rows,
    }).toEqual({
      hasCurrentMarker: false,
      rows: [
        expect.arrayContaining(["t-1", "claude-haiku-5-5", "1", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
        expect.arrayContaining(["t-1", "claude-haiku-5-5", "2", expect.stringMatching(/success/i), "not stated", expect.stringMatching(/^\d+[.]\ds$/)]),
      ],
    });
  });
});
