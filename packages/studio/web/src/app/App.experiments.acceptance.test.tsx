// @vitest-environment jsdom
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { collectionOnDisk, fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const scratches: string[] = [];

afterEach(async () => {
  await closeStudios();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
  cleanScratchRepos();
});

async function openWithExperiments(build: (dir: string, repo: { repoPath: string; commitSha: string }) => void): Promise<{ dir: string; repoPath: string; commitSha: string }> {
  const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
  const repo = createGitSubjectRepo();

  build(dir, repo);
  const { scratch, runEnv } = fakeClaudeScratch("floor-experiments-cli-", "#!/bin/sh\nexit 0\n");

  scratches.push(scratch);
  await openPage(EXPERIMENTS_COLLECTION, { dir, runEnv });

  return { dir, ...repo };
}

async function openExperiment(id: string): Promise<void> {
  await userEvent.click(await screen.findByText(id));
}

async function problemsText(): Promise<string | null> {
  return (await screen.findByRole("list", { name: "Problems" })).textContent;
}

function optionDisabled(combobox: HTMLElement, optionName: string): boolean {
  const option = within(combobox).getByRole("option", { name: optionName }) as HTMLOptionElement;

  return option.disabled;
}

async function waitForFile(filePath: string): Promise<void> {
  await waitFor(() => {
    if (!existsSync(filePath)) throw new Error(`missing ${filePath}`);
  });
}

describe("App experiments file and plan", () => {
  it("lists all experiments stored under <pack>/experiments/<id>/", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, { id: "alpha", ...repo });
      writeExperimentFile(dir, { id: "beta", ...repo });
    });

    const listed = await Promise.all([screen.findByText("alpha"), screen.findByText("beta")]);

    expect(listed.map((node) => node.textContent)).toEqual(["alpha", "beta"]);
  });

  it("fills Line and Station dropdowns from the open collection and disables human stations", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, { id: "alpha", ...repo });
    });
    await openExperiment("alpha");

    const lineSelect = await screen.findByRole("combobox", { name: /line/i });
    const stationSelect = await screen.findByRole("combobox", { name: /station/i });
    const lineOptions = within(lineSelect).getAllByRole("option").map((opt) => opt.textContent);
    const initialStates = {
      draftDisabled: optionDisabled(stationSelect, "draft"),
      polishDisabled: optionDisabled(stationSelect, "polish"),
      reviewDisabled: optionDisabled(stationSelect, "review"),
    };

    await userEvent.selectOptions(lineSelect, "flow");
    await within(stationSelect).findByRole("option", { name: "work" });

    expect({ lineOptions, initialStates, workDisabled: optionDisabled(stationSelect, "work") }).toEqual({
      lineOptions: expect.arrayContaining(["review-loop", "flow"]),
      initialStates: { draftDisabled: false, polishDisabled: false, reviewDisabled: true },
      workDisabled: false,
    });
  });

  it("shows Plan with the cells, their count, and the estimate, and writes plan.json", async () => {
    const { dir } = await openWithExperiments((folder, repo) => {
      writeExperimentFile(folder, {
        id: "alpha",
        ...repo,
        replicates: 2,
        arms: [{ model: "claude-sonnet-5-5" }, { model: "gpt-6" }],
        tasks: [
          { id: "t-1", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
          { id: "t-2", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-2.md" }, repo: { git: "subject" } } },
        ],
      });
    });
    await openExperiment("alpha");

    const planTab = screen.queryByRole("tab", { name: /plan/i });

    if (planTab) await userEvent.click(planTab);

    const countText = (await screen.findByText(/\b8\b.*cell/i)).textContent;
    const planFile = join(dir, "experiments", "alpha", "plan.json");

    await waitForFile(planFile);
    expect({
      countText,
      hasTasks: screen.getAllByText(/t-1/).length > 0 && screen.getAllByText(/t-2/).length > 0,
      hasArms: screen.getAllByText(/claude-sonnet-5-5/).length > 0 && screen.getAllByText(/gpt-6/).length > 0,
      hasEstimate: Boolean(screen.getByText(/\$|estimate/i)),
      planWritten: existsSync(planFile),
    }).toEqual({
      countText: expect.stringMatching(/\b8\b.*cell/i),
      hasTasks: true,
      hasArms: true,
      hasEstimate: true,
      planWritten: true,
    });
  });

  it("creates a subfolder with experiment.json and .gitignore when New creates an experiment", async () => {
    const { dir } = await openWithExperiments(() => undefined);

    await userEvent.click(await screen.findByRole("button", { name: /^new( experiment)?$/i }));
    const idBox = await screen.findByRole("textbox", { name: /id/i });

    await userEvent.clear(idBox);
    await userEvent.type(idBox, "gamma");
    await userEvent.click(await screen.findByRole("button", { name: /^(create|save)$/i }));

    await waitForFile(join(dir, "experiments", "gamma", "experiment.json"));
    const gitignore = readFileSync(join(dir, "experiments", "gamma", ".gitignore"), "utf8");

    expect({
      listed: Boolean(await screen.findByText("gamma")),
      ignoresTranscript: gitignore.includes("transcript.jsonl"),
      ignoresDiff: gitignore.includes("diff.patch"),
    }).toEqual({ listed: true, ignoresTranscript: true, ignoresDiff: true });
  });

  it("creates a new subfolder with copied experiment.json and .gitignore when Duplicate is used", async () => {
    const { dir } = await openWithExperiments((folder, repo) => {
      writeExperimentFile(folder, { id: "alpha", ...repo });
    });

    await openExperiment("alpha");
    const copiedFile = join(dir, "experiments", "alpha-copy", "experiment.json");

    await userEvent.click(await screen.findByRole("button", { name: /^duplicate$/i }));
    const idBox = await screen.findByRole("textbox", { name: /id/i });

    await userEvent.clear(idBox);
    await userEvent.type(idBox, "alpha-copy");
    await userEvent.click(await screen.findByRole("button", { name: /^(create|save|duplicate)$/i }));

    await waitForFile(copiedFile);
    const copied = JSON.parse(readFileSync(copiedFile, "utf8")) as { id: string; line: string };
    const gitignore = readFileSync(join(dir, "experiments", "alpha-copy", ".gitignore"), "utf8");

    expect({
      id: copied.id,
      line: copied.line,
      listed: Boolean(await screen.findByText("alpha-copy")),
      ignoresTranscript: gitignore.includes("transcript.jsonl"),
      ignoresDiff: gitignore.includes("diff.patch"),
    }).toEqual({ id: "alpha-copy", line: "review-loop", listed: true, ignoresTranscript: true, ignoresDiff: true });
  });

  it("refuses an id already used and does not overwrite the existing experiment folder", async () => {
    const { dir } = await openWithExperiments((folder, repo) => {
      writeExperimentFile(folder, { id: "alpha", ...repo });
    });
    const alphaFile = join(dir, "experiments", "alpha", "experiment.json");
    const originalAlpha = readFileSync(alphaFile, "utf8");

    await userEvent.click(await screen.findByRole("button", { name: /^new( experiment)?$/i }));
    const idBox = await screen.findByRole("textbox", { name: /id/i });

    await userEvent.clear(idBox);
    await userEvent.type(idBox, "alpha");
    await userEvent.click(await screen.findByRole("button", { name: /^(create|save)$/i }));

    expect({
      refusalAlert: Boolean(await screen.findByRole("alert")),
      preservedFile: readFileSync(alphaFile, "utf8"),
    }).toEqual({ refusalAlert: true, preservedFile: originalAlpha });
  });

  it("shows a line removed from the pack as missing and keeps the experiment file", async () => {
    const { dir } = await openWithExperiments((folder, repo) => {
      writeExperimentFile(folder, { id: "orphan", line: "removed-line", ...repo });
    });

    await openExperiment("orphan");

    expect({
      notice: (await screen.findByText(/removed-line.*missing|missing.*removed-line/i)).textContent,
      keptLine: (JSON.parse(readFileSync(join(dir, "experiments", "orphan", "experiment.json"), "utf8")) as { line: string }).line,
    }).toEqual({
      notice: expect.stringMatching(/removed-line.*missing|missing.*removed-line/i),
      keptLine: "removed-line",
    });
  });

  it("validates live when switching to a station with different needs", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, { id: "alpha", ...repo });
    });
    await openExperiment("alpha");

    await userEvent.selectOptions(await screen.findByRole("combobox", { name: /station/i }), "polish");

    expect(await problemsText()).toMatch(/which station polish (requires|does not declare)/);
  });

  it("validates a start_sha that is not in the subject git repository", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, {
        id: "bad-sha",
        ...repo,
        tasks: [{ id: "t-1", startSha: "0000000000000000000000000000000000000000", needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } }],
      });
    });
    await openExperiment("bad-sha");

    expect(await problemsText()).toMatch(/start_sha 0{40} is not in/);
  });

  it("validates undeclared needs and missing required needs", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, {
        id: "bad-needs",
        ...repo,
        tasks: [{ id: "t-1", startSha: repo.commitSha, needs: { ghost: { value: "x" } } }],
      });
    });
    await openExperiment("bad-needs");

    expect(await problemsText()).toMatch(/undeclared|not declared|ghost|missing.*ticket|ticket.*missing/i);
  });

  it("validates zero replicates", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, { id: "zero-reps", ...repo, replicates: 0 });
    });
    await openExperiment("zero-reps");

    expect(await problemsText()).toMatch(/replicate/i);
  });

  it("validates duplicate task ids", async () => {
    await openWithExperiments((dir, repo) => {
      writeExperimentFile(dir, {
        id: "dup-tasks",
        ...repo,
        tasks: [
          { id: "t-1", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
          { id: "t-1", startSha: repo.commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
        ],
      });
    });
    await openExperiment("dup-tasks");

    expect(await problemsText()).toMatch(/task id t-1 is used twice/);
  });
});
