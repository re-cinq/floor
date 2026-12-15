// @vitest-environment jsdom
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { agentMarkdown, lineYaml } from "../../../src/backend/collection-view.fixtures";
import { collectionOnDisk, fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, writeExperimentFile } from "./experiments-acceptance.fixtures";

const NEWLINE = String.fromCharCode(10);
const scratches: string[] = [];

const AGENT_WITH_PRICES = agentMarkdown(
  "Work {ticket}.",
  ["prices:", "  claude-sonnet-5-5:", "    input_per_million: 3", "    output_per_million: 15", ""].join(NEWLINE),
);

const ALPHA_LINE = `line:
  id: alpha
  entry: review
  exit: done
  args:
    ticket:
      kind: value
      subject: true
  nodes:
    - id: review
      station: review
    - id: draft
      station: draft
    - id: done
  edges:
    - from: review
      to: draft
      on: approved
    - from: draft
      to: done
      on: success
stations:
  review:
    description: Human review before drafting.
    kind: human
    outcomes:
      - approved
    needs:
      - name: ticket
        kind: value
    produces: []
  draft:
    description: Drafts the work.
    kind: agent
    agent_definition: writer
    outcomes:
      - success
    needs:
      - name: ticket
        kind: value
    produces: []
`;

const TWO_LINE_COLLECTION: CollectionFile[] = [
  { path: "alpha/assembly-line.yaml", text: ALPHA_LINE },
  { path: "alpha/agents/writer.md", text: AGENT_WITH_PRICES },
  { path: "beta/assembly-line.yaml", text: lineYaml("beta", "beta-writer") },
  { path: "beta/agents/beta-writer.md", text: AGENT_WITH_PRICES },
];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("App experiment New defaults and Edit JSON", () => {
  it("creates from the sidebar with the first line's first agent station and no judge", async () => {
    const dir = collectionOnDisk(TWO_LINE_COLLECTION);

    scratches.push(dir);
    await openPage(TWO_LINE_COLLECTION, { dir, runEnv: claudeEnv() });
    await createNamedFromSidebar("gamma");

    const file = join(dir, "experiments", "gamma", "experiment.json");

    await waitForFile(file);
    const stored = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

    expect({ line: stored.line, station: stored.station, hasJudge: "judge" in stored }).toEqual({
      line: "alpha",
      station: "draft",
      hasJudge: false,
    });
  });

  it("saves a New experiment after filling subject.repo in the JSON and ticking a model, syncing arms into the JSON", async () => {
    const dir = collectionOnDisk(TWO_LINE_COLLECTION);

    scratches.push(dir);
    await openPage(TWO_LINE_COLLECTION, { dir, runEnv: claudeEnv() });
    await createNamedFromSidebar("gamma");
    await userEvent.click(await screen.findByText("gamma"));

    const { repoPath } = createGitSubjectRepo();

    expect(await fillNewExperimentAndSave(dir, repoPath)).toEqual({
      saveEnabledBeforeRepo: false,
      armsInJson: [{ model: "claude-sonnet-5-5" }],
      savedRepo: repoPath,
      savedArms: [{ model: "claude-sonnet-5-5" }],
      hasJudge: false,
    });
  });

  it("saves subject, task, judge, and line edited in the JSON, syncs the Line dropdown and the cell count before Save, and plans 1 cell per arm", async () => {
    const dir = collectionOnDisk(TWO_LINE_COLLECTION);

    scratches.push(dir);
    const { repoPath, commitSha } = createGitSubjectRepo();
    const experimentFile = writeExperimentFile(dir, {
      id: "alpha-exp",
      line: "alpha",
      station: "draft",
      repoPath: "placeholder-repo",
      commitSha,
      tasks: [],
      arms: [{ model: "claude-sonnet-5-5" }],
    });

    await openPage(TWO_LINE_COLLECTION, { dir, runEnv: claudeEnv() });
    await userEvent.click(await screen.findByText("alpha-exp"));

    expect(await editJsonAndPlan(experimentFile, repoPath, commitSha)).toEqual({
      syncedLine: "beta",
      cellsBeforeSave: "1 task × 1 model × 1 replicate = 1 cell",
      savedLine: "beta",
      savedStation: "work",
      savedRepo: repoPath,
      savedTaskIds: ["t-1"],
      savedJudge: { model: "claude-opus-5-5" },
      hasOneCell: true,
      hasTaskRow: true,
    });
  });

  it("disables Save, names the problem, and writes nothing on unparseable JSON or empty judge.model", async () => {
    const dir = collectionOnDisk(TWO_LINE_COLLECTION);

    scratches.push(dir);
    const { repoPath, commitSha } = createGitSubjectRepo();
    const experimentFile = writeExperimentFile(dir, {
      id: "alpha-exp",
      line: "alpha",
      station: "draft",
      repoPath,
      commitSha,
      tasks: [{ id: "t-1", startSha: commitSha, needs: { ticket: { value: "Solve 1" } } }],
      arms: [{ model: "claude-sonnet-5-5" }],
    });

    await openPage(TWO_LINE_COLLECTION, { dir, runEnv: claudeEnv() });
    await userEvent.click(await screen.findByText("alpha-exp"));

    expect(await probeInvalidJsonStates(experimentFile)).toEqual({
      parseState: { saveEnabled: false, text: expect.stringMatching(/json|parse|syntax|expected|property/i), unchanged: true },
      schemaState: { saveEnabled: false, text: expect.stringContaining("judge.model"), unchanged: true },
    });
  });

  it.each([
    { kind: "JSON that does not parse", typed: "{ not valid json", problem: /not valid JSON/ },
    { kind: "JSON that is not an object", typed: "[1, 2]", problem: /must be a JSON object/ },
  ])("keeps Save disabled and writes nothing when $kind is typed after an unsaved valid edit", async ({ typed, problem }) => {
    const dir = collectionOnDisk(TWO_LINE_COLLECTION);

    scratches.push(dir);
    const { repoPath, commitSha } = createGitSubjectRepo();
    const experimentFile = writeExperimentFile(dir, {
      id: "alpha-exp",
      line: "alpha",
      station: "draft",
      repoPath,
      commitSha,
      tasks: [{ id: "t-1", startSha: commitSha, needs: { ticket: { value: "Solve 1" } } }],
      arms: [{ model: "claude-sonnet-5-5" }],
    });

    await openPage(TWO_LINE_COLLECTION, { dir, runEnv: claudeEnv() });
    await userEvent.click(await screen.findByText("alpha-exp"));

    expect(await probeTypedAfterValidEdit(experimentFile, typed)).toEqual({
      saveEnabledAfterValidEdit: true,
      saveEnabled: false,
      text: expect.stringMatching(problem),
      unchanged: true,
    });
  });
});

function claudeEnv(): Record<string, string> {
  const { scratch, runEnv } = fakeClaudeScratch("studio-exp-json-", ["#!/bin/sh", "exit 0", ""].join(NEWLINE));

  scratches.push(scratch);

  return runEnv;
}

async function createNamedFromSidebar(id: string): Promise<void> {
  await userEvent.click(await screen.findByRole("button", { name: /^new experiment$/i }));
  await userEvent.type(await screen.findByRole("textbox", { name: /id/i }), id);
  await userEvent.click(await screen.findByRole("button", { name: /^create$/i }));
}

async function fillNewExperimentAndSave(dir: string, repoPath: string) {
  const jsonEditor = (await screen.findByRole("textbox", { name: /json/i })) as HTMLTextAreaElement;
  const saveButton = screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement;
  const saveEnabledBeforeRepo = !saveButton.disabled;
  const current = JSON.parse(jsonEditor.value) as Record<string, unknown>;

  setJson(jsonEditor, { ...current, subject: { repo: repoPath, checks: [] } });
  const armsInJson = await tickSonnetAndSave(jsonEditor, saveButton);
  const saved = JSON.parse(readFileSync(join(dir, "experiments", "gamma", "experiment.json"), "utf8")) as Record<string, unknown>;

  return {
    saveEnabledBeforeRepo,
    armsInJson,
    savedRepo: (saved.subject as { repo: string }).repo,
    savedArms: saved.arms,
    hasJudge: "judge" in saved,
  };
}

async function tickSonnetAndSave(jsonEditor: HTMLTextAreaElement, saveButton: HTMLButtonElement): Promise<unknown[]> {
  const modelsGroup = await screen.findByRole("group", { name: /models/i });

  await userEvent.click(await within(modelsGroup).findByRole("checkbox", { name: /^claude-sonnet-5-5(\s|$)/ }));
  const armsInJson = (JSON.parse(jsonEditor.value) as { arms: unknown[] }).arms;

  await saveWhenReady(saveButton);

  return armsInJson;
}

async function editJsonAndPlan(experimentFile: string, repoPath: string, commitSha: string) {
  const jsonEditor = (await screen.findByRole("textbox", { name: /json/i })) as HTMLTextAreaElement;
  const lineSelect = (await screen.findByRole("combobox", { name: /^line$/i })) as HTMLSelectElement;
  const current = JSON.parse(jsonEditor.value) as Record<string, unknown>;

  setJson(jsonEditor, {
    ...current,
    line: "beta",
    station: "work",
    subject: { repo: repoPath, checks: [] },
    tasks: [{ id: "t-1", start_sha: commitSha, needs: { ticket: { value: "Solve 1" } } }],
    judge: { model: "claude-opus-5-5" },
  });

  const syncedLine = lineSelect.value;
  const cellsBeforeSave = (await screen.findByText(/= \d+ cells?$/)).textContent;

  await saveWhenReady(screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement);
  const saved = readSavedExperiment(experimentFile);
  const plan = await openPlanAndRead();

  return { syncedLine, cellsBeforeSave, ...saved, ...plan };
}

function readSavedExperiment(experimentFile: string) {
  const saved = JSON.parse(readFileSync(experimentFile, "utf8")) as {
    line: string;
    station: string;
    subject: { repo: string };
    tasks: { id: string }[];
    judge: { model: string };
  };

  return {
    savedLine: saved.line,
    savedStation: saved.station,
    savedRepo: saved.subject.repo,
    savedTaskIds: saved.tasks.map((task) => task.id),
    savedJudge: saved.judge,
  };
}

async function openPlanAndRead() {
  await userEvent.click(screen.getByRole("tab", { name: /^plan$/i }));
  const planPanel = await screen.findByRole("tabpanel", { name: /^plan$/i });

  return {
    hasOneCell: Boolean(await within(planPanel).findByText(/1 cells?/i)),
    hasTaskRow: Boolean(within(planPanel).getByText("t-1")),
  };
}

async function probeInvalidJsonStates(experimentFile: string) {
  const before = readFileSync(experimentFile, "utf8");
  const jsonEditor = (await screen.findByRole("textbox", { name: /json/i })) as HTMLTextAreaElement;
  const saveButton = screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement;
  const valid = JSON.parse(jsonEditor.value) as Record<string, unknown>;

  setJson(jsonEditor, "{ not valid json");
  const parseProblems = await screen.findByRole("list", { name: "Problems" });
  const parseState = { saveEnabled: !saveButton.disabled, text: parseProblems.textContent, unchanged: readFileSync(experimentFile, "utf8") === before };

  setJson(jsonEditor, { ...valid, judge: { model: "" } });
  await waitFor(() => {
    const text = screen.getByRole("list", { name: "Problems" }).textContent;

    if (!/judge\.model/.test(text)) throw new Error(`waiting for judge.model problem, got: ${text}`);
  });
  const schemaState = { saveEnabled: !saveButton.disabled, text: screen.getByRole("list", { name: "Problems" }).textContent, unchanged: readFileSync(experimentFile, "utf8") === before };

  return { parseState, schemaState };
}

async function probeTypedAfterValidEdit(experimentFile: string, typed: string) {
  const jsonEditor = (await screen.findByRole("textbox", { name: /json/i })) as HTMLTextAreaElement;
  const saveButton = screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement;
  const valid = JSON.parse(jsonEditor.value) as Record<string, unknown>;

  setJson(jsonEditor, { ...valid, judge: { model: "claude-opus-5-5" } });
  await waitForSaveEnabled(saveButton);
  const saveEnabledAfterValidEdit = !saveButton.disabled;
  const before = readFileSync(experimentFile, "utf8");

  setJson(jsonEditor, typed);
  const problems = await screen.findByRole("list", { name: "Problems" });

  if (!saveButton.disabled) await userEvent.click(saveButton);

  return { saveEnabledAfterValidEdit, saveEnabled: !saveButton.disabled, text: problems.textContent, unchanged: readFileSync(experimentFile, "utf8") === before };
}

async function saveWhenReady(saveButton: HTMLButtonElement): Promise<void> {
  await waitForSaveEnabled(saveButton);
  await userEvent.click(saveButton);
  await waitForSaveSettled(saveButton);
}

async function waitForFile(file: string): Promise<void> {
  await waitFor(() => {
    if (!existsSync(file)) throw new Error(`${file} not written yet`);
  });
}

async function waitForSaveEnabled(saveButton: HTMLButtonElement): Promise<void> {
  await waitFor(() => {
    if (saveButton.disabled) throw new Error("saveButton is still disabled");
  });
}

async function waitForSaveSettled(saveButton: HTMLButtonElement): Promise<void> {
  await waitFor(() => {
    if (!saveButton.disabled) throw new Error("save has not settled yet");
  });
}

function setJson(editor: HTMLTextAreaElement, value: unknown): void {
  fireEvent.change(editor, { target: { value: typeof value === "string" ? value : JSON.stringify(value, null, 2) } });
}
