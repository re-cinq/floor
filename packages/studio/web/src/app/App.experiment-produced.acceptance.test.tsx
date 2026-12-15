// @vitest-environment jsdom
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { agentMarkdown } from "../../../src/backend/collection-view.fixtures";
import { isolatedCellEnv, NEWLINE } from "../../../src/backend/experiment-run-cell.fixtures";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage, reloadPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const REVIEW_LOOP_WRITE_YAML = [
  "line:",
  "  id: review-loop",
  "  entry: write",
  "  exit: done",
  "  args:",
  "    topic:",
  "      kind: value",
  "      subject: true",
  "  nodes:",
  "    - id: write",
  "      station: draft-writer",
  "    - id: done",
  "  edges:",
  "    - from: write",
  "      to: done",
  "      on: success",
  "stations:",
  "  draft-writer:",
  "    description: Drafts a note from the topic.",
  "    kind: agent",
  "    agent_definition: draft-writer",
  "    outcomes: [success, failed]",
  "    needs:",
  "      - name: topic",
  "        kind: value",
  "    produces:",
  "      - name: draft",
  "        kind: file",
  "        path: draft.md",
  "",
].join(NEWLINE);

const BINARY_PREVIEW_YAML = [
  "line:",
  "  id: render-line",
  "  entry: render",
  "  exit: done",
  "  args:",
  "    topic:",
  "      kind: value",
  "      subject: true",
  "  nodes:",
  "    - id: render",
  "      station: renderer",
  "    - id: done",
  "  edges:",
  "    - from: render",
  "      to: done",
  "      on: success",
  "stations:",
  "  renderer:",
  "    description: Renders a binary preview.",
  "    kind: agent",
  "    agent_definition: renderer",
  "    outcomes: [success]",
  "    needs:",
  "      - name: topic",
  "        kind: value",
  "    produces:",
  "      - name: preview",
  "        kind: file",
  "        path: preview.png",
  "",
].join(NEWLINE);

function writeCollectionFiles(): CollectionFile[] {
  return [
    { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_WRITE_YAML },
    { path: "review-loop/agents/draft-writer.md", text: agentMarkdown("Write about {topic}.") },
  ];
}

function binaryCollectionFiles(): CollectionFile[] {
  return [
    { path: "render-line/assembly-line.yaml", text: BINARY_PREVIEW_YAML },
    { path: "render-line/agents/renderer.md", text: agentMarkdown("Render {topic}.") },
  ];
}

function cliEnvWriting(shellAction: string, sourceFile?: { name: string; bytes: Uint8Array }): Record<string, string> {
  const resultLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
  const env = isolatedCellEnv(scratches, "");
  if (sourceFile) writeFileSync(join(env.scratch, sourceFile.name), sourceFile.bytes);
  const script = [
    "#!/bin/sh",
    'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
    sourceFile ? `cp '${join(env.scratch, sourceFile.name)}' '${sourceFile.name}'` : shellAction,
    `printf '%s%s' '${resultLine}' '${NEWLINE}'`,
    "",
  ].join(NEWLINE);

  writeFileSync(`${env.scratch}/bin/claude`, script, { mode: 0o755 });

  return env.runEnv;
}

function setupTopicExperiment(files: CollectionFile[], line: string, station: string) {
  const dir = collectionOnDisk(files);
  const { repoPath, commitSha } = createGitSubjectRepo();
  const experimentFile = writeExperimentFile(dir, {
    id: "draft-models",
    line,
    station,
    repoPath,
    commitSha,
    replicates: 1,
    arms: [{ model: "claude-haiku-5-5" }],
    tasks: [{ id: "retry-notes", startSha: commitSha, needs: { topic: { value: "Automatic retries on HTTP 502" } } }],
  });
  const stored = JSON.parse(readFileSync(experimentFile, "utf8")) as Record<string, unknown>;
  const subject = stored["subject"] as Record<string, unknown>;

  scratches.push(dir);
  delete subject["setup"];
  subject["checks"] = [];
  writeFileSync(experimentFile, JSON.stringify(stored, null, 2));

  return { dir };
}

async function runAndOpenOnPlanAndResults() {
  await userEvent.click(await screen.findByText("draft-models"));
  await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));

  const row = await screen.findByRole("row", { name: /retry-notes/ });

  await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
  await userEvent.click(await within(row).findByRole("button", { name: /done:\s*success/i }));

  return { ...(await openPlanProduced()), resultsProducedText: await openResultsProduced() };
}

async function openPlanProduced() {
  const planPanel = within(await screen.findByRole("tabpanel", { name: /^plan$/i }));
  const diffRegion = await planPanel.findByRole("region", { name: "Diff" });
  const planProduced = await planPanel.findByRole("region", { name: "Produced" });

  return {
    producedFollowsDiff: Boolean(diffRegion.compareDocumentPosition(planProduced) & Node.DOCUMENT_POSITION_FOLLOWING),
    planProducedText: planProduced.textContent,
  };
}

async function openResultsProduced() {
  await userEvent.click(screen.getByRole("tab", { name: /^results$/i }));
  const resultsPanel = within(await screen.findByRole("tabpanel", { name: /^results$/i }));
  const cellsTable = within((await resultsPanel.findAllByRole("table")).at(-1) as HTMLElement);
  const resultRow = await cellsTable.findByRole("row", { name: /retry-notes/ });

  await userEvent.click(within(resultRow).getByRole("button", { name: "retry-notes" }));
  const resultsProduced = await resultsPanel.findByRole("region", { name: "Produced" });

  return resultsProduced.textContent;
}

function readStoredCellProduced(dir: string): unknown {
  const cellsDir = join(dir, "experiments", "draft-models", "cells");
  const [version = ""] = readdirSync(cellsDir);
  const cellFile = join(cellsDir, version, "retry-notes", "claude-haiku-5-5", "rep-1", "cell.json");

  return (JSON.parse(readFileSync(cellFile, "utf8")) as { produced?: unknown }).produced;
}

describe("App experiment cell Produced section", () => {
  it("shows a Produced section under Diff on Plan and in the opened cell on Results with draft.md and its text when a done cell of write wrote draft.md", async () => {
    const files = writeCollectionFiles();
    const { dir } = setupTopicExperiment(files, "review-loop", "write");
    const runEnv = cliEnvWriting(`printf '# Retry notes%s%sAutomatic retries.%s' '${NEWLINE}' '${NEWLINE}' '${NEWLINE}' > draft.md`);

    await openPage(files, { dir, runEnv });
    const opened = await runAndOpenOnPlanAndResults();

    expect(opened).toEqual({
      producedFollowsDiff: true,
      planProducedText: expect.stringMatching(/draft\.md[\s\S]*# Retry notes/),
      resultsProducedText: expect.stringMatching(/draft\.md[\s\S]*# Retry notes/),
    });
  });

  it("shows draft.md: not written in the Produced section on Plan and Results when cell.json has produced: [{ name: 'draft', found: false }]", async () => {
    const files = writeCollectionFiles();
    const { dir } = setupTopicExperiment(files, "review-loop", "write");
    const runEnv = cliEnvWriting(":");

    await openPage(files, { dir, runEnv });
    await userEvent.click(await screen.findByText("draft-models"));
    await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));
    const row = await screen.findByRole("row", { name: /retry-notes/ });

    await userEvent.click(within(row).getByRole("button", { name: /^run$/i }));
    await within(row).findByRole("button", { name: /done:\s*success/i });

    reloadPage();
    await userEvent.click(await screen.findByText("draft-models"));
    await userEvent.click(await screen.findByRole("tab", { name: /^plan$/i }));
    const reloadedRow = await screen.findByRole("row", { name: /retry-notes/ });

    await userEvent.click(await within(reloadedRow).findByRole("button", { name: /done:\s*success/i }));
    const planPanel = within(await screen.findByRole("tabpanel", { name: /^plan$/i }));
    const planProduced = await planPanel.findByRole("region", { name: "Produced" });

    await userEvent.click(screen.getByRole("tab", { name: /^results$/i }));
    const resultsPanel = within(await screen.findByRole("tabpanel", { name: /^results$/i }));
    const cellsTable = within((await resultsPanel.findAllByRole("table")).at(-1) as HTMLElement);

    await userEvent.click(within(await cellsTable.findByRole("row", { name: /retry-notes/ })).getByRole("button", { name: "retry-notes" }));
    const resultsProduced = await resultsPanel.findByRole("region", { name: "Produced" });

    expect({
      storedProduced: readStoredCellProduced(dir),
      planProducedText: planProduced.textContent,
      resultsProducedText: resultsProduced.textContent,
    }).toEqual({
      storedProduced: [{ name: "draft", found: false }],
      planProducedText: expect.stringContaining("draft.md: not written"),
      resultsProducedText: expect.stringContaining("draft.md: not written"),
    });
  });

  it("shows the file name and size in the Produced section on Plan and Results when a done cell writes a non-text file", async () => {
    const files = binaryCollectionFiles();
    const { dir } = setupTopicExperiment(files, "render-line", "render");
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const runEnv = cliEnvWriting("", { name: "preview.png", bytes: pngBytes });

    await openPage(files, { dir, runEnv });
    const opened = await runAndOpenOnPlanAndResults();
    const sizePattern = /\b12\s*(?:B|bytes?)\b/i;

    expect({
      producedFollowsDiff: opened.producedFollowsDiff,
      planHasName: opened.planProducedText.includes("preview.png"),
      planHasSize: sizePattern.test(opened.planProducedText),
      planHasRawBinaryText: opened.planProducedText.includes("PNG"),
      resultsHasName: opened.resultsProducedText.includes("preview.png"),
      resultsHasSize: sizePattern.test(opened.resultsProducedText),
      resultsHasRawBinaryText: opened.resultsProducedText.includes("PNG"),
    }).toEqual({
      producedFollowsDiff: true,
      planHasName: true,
      planHasSize: true,
      planHasRawBinaryText: false,
      resultsHasName: true,
      resultsHasSize: true,
      resultsHasRawBinaryText: false,
    });
  });
});
