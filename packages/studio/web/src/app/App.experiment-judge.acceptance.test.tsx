// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { cellCollectionFiles, isolatedCellEnv, NEWLINE } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage, reloadPage } from "./app-page.fixtures";

const ARM_MODEL = "claude-haiku-5-5";
const JUDGE_MODEL = "claude-opus-5-5";
const CELL_COST_USD = 0.1;
const T1_JUDGE_COST_USD = 0.05;
const T2_BAD_TRY_COST_USD = 0.01;
const T2_GOOD_COST_USD = 0.03;
const GRADE_THREE = 3;
const GRADE_FOUR = 4;
const GRADE_FIVE = 5;

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function createRepoWithRef() {
  const repo = mkdtempSync(join(tmpdir(), "floor-exp-ui-judge-"));

  scratches.push(repo);
  execFileSync("git", ["-C", repo, "init", "-q"]);
  writeFileSync(join(repo, "file.txt"), `seed${NEWLINE}`);
  execFileSync("git", ["-C", repo, "add", "file.txt"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "start"]);
  const startSha = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

  writeFileSync(join(repo, "file.txt"), `reference${NEWLINE}`);
  execFileSync("git", ["-C", repo, "add", "file.txt"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "reference"]);
  const refSha = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

  execFileSync("git", ["-C", repo, "checkout", "-q", startSha]);

  return { repo, startSha, refSha };
}

function createJudgeUiEnv() {
  const env = isolatedCellEnv(scratches, "");
  const fixFlagFile = join(env.scratch, "fix-t2.flag");
  const driverFile = join(env.scratch, "ui-judge-driver.mjs");

  writeFileSync(driverFile, judgeUiDriverCode(fixFlagFile));
  writeFileSync(
    join(env.scratch, "bin", "claude"),
    ["#!/bin/sh", 'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi', `exec "${process.execPath}" "${driverFile}" "$@"`, ""].join(NEWLINE),
    { mode: 0o755 },
  );

  return {
    runEnv: env.runEnv,
    enableT2JudgeSuccess: () => writeFileSync(fixFlagFile, "ok"),
  };
}

function judgeUiDriverCode(fixFlagFile: string): string {
  return [
    'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'const args = process.argv.slice(2);',
    'const modelIndex = args.indexOf("--model");',
    'const model = modelIndex >= 0 ? args[modelIndex + 1] : "";',
    'const prompt = readFileSync(0, "utf8");',
    `if (model === ${JSON.stringify(JUDGE_MODEL)}) {`,
    '  if (prompt.includes("task-one")) {',
    `    const line = { type: "result", result: JSON.stringify({ correctness: ${GRADE_FOUR}, completeness: ${GRADE_FIVE}, closeness: ${GRADE_THREE}, rationale: "Solid implementation." }), total_cost_usd: ${T1_JUDGE_COST_USD} };`,
    `    process.stdout.write(JSON.stringify(line) + ${JSON.stringify(NEWLINE)});`,
    `  } else if (existsSync(${JSON.stringify(fixFlagFile)})) {`,
    `    const line = { type: "result", result: JSON.stringify({ correctness: ${GRADE_FIVE}, completeness: ${GRADE_FOUR}, rationale: "Clean fix without reference." }), total_cost_usd: ${T2_GOOD_COST_USD} };`,
    `    process.stdout.write(JSON.stringify(line) + ${JSON.stringify(NEWLINE)});`,
    "  } else {",
    `    const line = { type: "result", result: "not valid json", total_cost_usd: ${T2_BAD_TRY_COST_USD} };`,
    `    process.stdout.write(JSON.stringify(line) + ${JSON.stringify(NEWLINE)});`,
    "  }",
    "} else {",
    '  if (prompt.includes("task-err")) process.exit(1);',
    '  writeFileSync(join(process.cwd(), "draft.md"), "Draft.\\n");',
    `  const resultText = ["Done.", "LORE_NODE_RESULT: success"].join(${JSON.stringify(NEWLINE)});`,
    `  process.stdout.write(JSON.stringify({ type: "result", result: resultText, total_cost_usd: ${CELL_COST_USD} }) + ${JSON.stringify(NEWLINE)});`,
    "}",
    "",
  ].join(NEWLINE);
}

function writeUiExperiment(dir: string, repo: string, startSha: string, refSha: string) {
  const folder = join(dir, "experiments", "alpha");

  mkdirSync(join(folder, "tasks"), { recursive: true });
  for (const id of ["t-1", "t-2", "t-err"]) writeFileSync(join(folder, "tasks", `${id}.md`), `# ${id}${NEWLINE}`);

  const spec = {
    id: "alpha",
    line: "flow",
    station: "work",
    runs_on: "local",
    subject: { repo, checks: [] },
    tasks: [
      { id: "t-1", start_sha: startSha, reference_sha: refSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "task-one" } } },
      { id: "t-2", start_sha: startSha, needs: { ticket: { file: "tasks/t-2.md" }, repo: { git: "subject" }, note: { value: "task-two" } } },
      { id: "t-err", start_sha: startSha, needs: { ticket: { file: "tasks/t-err.md" }, repo: { git: "subject" }, note: { value: "task-err" } } },
    ],
    arms: [{ model: ARM_MODEL }],
    replicates: 1,
    parallel: 1,
    budget_usd: 10,
    judge: { model: JUDGE_MODEL },
  };

  writeFileSync(join(folder, "experiment.json"), JSON.stringify(spec, null, 2));
}

async function openAlphaTab(name: RegExp) {
  await userEvent.click(await screen.findByRole("link", { name: /^alpha/ }));
  await userEvent.click(await screen.findByRole("tab", { name }));
}

async function runAndReadInitialResults() {
  await openAlphaTab(/^plan$/i);
  await runCellRow("t-1", /done:\s*success/i);
  await runCellRow("t-2", /done:\s*success/i);
  await runCellRow("t-err", /error:/i);
  await userEvent.click(screen.getByRole("tab", { name: /^results$/i }));
  const resultsPanel = await screen.findByRole("tabpanel", { name: /^results$/i });
  const cellsTable = (await within(resultsPanel).findAllByRole("table")).at(-1) as HTMLElement;
  const headers = await within(cellsTable).findAllByRole("columnheader");
  const judgeColumnIndex = headers.findIndex((header) => /^judge$/i.test(header.textContent));
  const initialTotalLine = (await within(resultsPanel).findByText(/judge.*\$0\.07|\$0\.07.*judge/i)).textContent;
  const initialColumnValues = await judgeColumnValues(resultsPanel, judgeColumnIndex);

  return { resultsPanel, judgeColumnIndex, initialTotalLine, initialColumnValues };
}

async function runCellRow(task: string, expectedEnd: RegExp) {
  const row = await screen.findByRole("row", { name: new RegExp(task) });

  await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
  await within(row).findByText(expectedEnd);
}

async function judgeColumnValues(panel: HTMLElement, judgeColumnIndex: number) {
  const valueOf = async (task: string) => {
    const cellsTable = (await within(panel).findAllByRole("table")).at(-1) as HTMLElement;
    const row = await within(cellsTable).findByRole("row", { name: new RegExp(task) });
    const cells = within(row).getAllByRole("cell");

    return cells.at(judgeColumnIndex)?.textContent ?? null;
  };

  return { taskOne: await valueOf("t-1"), taskTwo: await valueOf("t-2"), taskErr: await valueOf("t-err") };
}

async function inspectOpenedAndRejudge(resultsPanel: HTMLElement, judgeColumnIndex: number, enableT2JudgeSuccess: () => void) {
  await openResultCell(resultsPanel, "t-1");
  await within(resultsPanel).findByText(/Solid implementation\./);
  const taskOneHasCost = resultsPanel.textContent.includes("$0.05");
  const taskOneGrades = ["correctness: 4", "completeness: 5", "closeness: 3"].filter((grade) => resultsPanel.textContent.includes(grade));
  const rejudged = await rejudgeTaskTwo(resultsPanel, judgeColumnIndex, enableT2JudgeSuccess);

  return { taskOneHasCost, taskOneGrades, ...rejudged };
}

async function rejudgeTaskTwo(resultsPanel: HTMLElement, judgeColumnIndex: number, enableT2JudgeSuccess: () => void) {
  enableT2JudgeSuccess();
  await openResultCell(resultsPanel, "t-2");
  const taskTwoError = (await within(resultsPanel).findByText(/could not be read/)).textContent;

  await userEvent.click(await within(resultsPanel).findByRole("button", { name: /judge again/i }));
  await within(resultsPanel).findByText(/Clean fix without reference\./);
  const updatedColumnValues = await judgeColumnValues(resultsPanel, judgeColumnIndex);
  const updatedTotalLine = (await within(resultsPanel).findByText(/judge.*\$0\.08|\$0\.08.*judge/i)).textContent;

  return { taskTwoError, updatedTaskTwo: updatedColumnValues.taskTwo, updatedTotalLine };
}

async function openResultCell(panel: HTMLElement, task: string) {
  const row = await within(panel).findByRole("row", { name: new RegExp(task) });
  const button = within(row).queryByRole("button");

  await userEvent.click(button ?? row);
}

describe("App experiment LLM judge", () => {
  it("shows Judge mean, error, and dash in Results, total judge cost on its own line, cell grades and rationale or error when opened, and replaces error with grades on Judge again", async () => {
    const { repo, startSha, refSha } = createRepoWithRef();
    const { runEnv, enableT2JudgeSuccess } = createJudgeUiEnv();
    const dir = collectionOnDisk(cellCollectionFiles());

    scratches.push(dir);
    writeUiExperiment(dir, repo, startSha, refSha);
    await openPage(cellCollectionFiles(), { dir, runEnv });
    const { resultsPanel, judgeColumnIndex, initialTotalLine, initialColumnValues } = await runAndReadInitialResults();
    const afterRejudge = await inspectOpenedAndRejudge(resultsPanel, judgeColumnIndex, enableT2JudgeSuccess);

    reloadPage();
    await openAlphaTab(/^results$/i);
    const reloadedPanel = await screen.findByRole("tabpanel", { name: /^results$/i });

    expect({
      hasJudgeColumn: judgeColumnIndex > -1,
      initialColumnValues,
      initialTotalLine,
      ...afterRejudge,
      reloadedTaskTwo: (await judgeColumnValues(reloadedPanel, judgeColumnIndex)).taskTwo,
    }).toEqual({
      hasJudgeColumn: true,
      initialColumnValues: { taskOne: "4.0", taskTwo: "error", taskErr: "–" },
      initialTotalLine: expect.stringMatching(/0\.07/),
      taskOneHasCost: true,
      taskOneGrades: ["correctness: 4", "completeness: 5", "closeness: 3"],
      taskTwoError: expect.stringMatching(/^the judge's answer could not be read: /),
      updatedTaskTwo: "4.5",
      updatedTotalLine: expect.stringMatching(/0\.08/),
      reloadedTaskTwo: "4.5",
    });
  });
});
