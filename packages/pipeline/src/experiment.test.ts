import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cellsOf, experimentSchema, planOf, shaProblemsOf, validateExperiment, writePlan } from "./experiment.js";

const SHA = "a".repeat(40);

const FILE = {
  id: "alpha",
  line: "review-loop",
  station: "draft",
  runs_on: "local",
  subject: { repo: "~/src/sample", setup: "npm ci", checks: [{ name: "test", command: "npm test", timeout_minutes: 15 }] },
  tasks: [
    { id: "t-1", start_sha: SHA, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } },
    { id: "t-2", start_sha: SHA, needs: { ticket: { file: "tasks/t-2.md" } } },
  ],
  arms: [{ model: "claude-sonnet-5-5" }, { model: "gpt-6", effort: "high" }],
  replicates: 2,
  parallel: 1,
  budget_usd: 10,
  judge: { model: "claude-opus-5-5" },
};

describe("cellsOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("expands the file into one cell for each task, arm and replicate", () => {
    const cells = cellsOf(experimentSchema.parse(FILE));

    expect({ count: cells.length, first: cells[0], last: cells[7] }).toEqual({
      count: 8,
      first: { task: "t-1", arm: "claude-sonnet-5-5", replicate: 1 },
      last: { task: "t-2", arm: "gpt-6-high", replicate: 2 },
    });
  });
});

describe("runs_on", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("accepts local or a floor and cluster, and refuses any other text", () => {
    const parsed = (runsOn: unknown) => experimentSchema.safeParse({ ...FILE, runs_on: runsOn }).success;

    expect([parsed("local"), parsed({ floor: "prod", cluster: "east" }), parsed("somewhere"), parsed({ floor: "prod" })]).toEqual([true, true, false, false]);
  });
});

describe("planOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("lists the cells with their count and an estimate of the waves and the most it can cost", () => {
    const plan = planOf(experimentSchema.parse({ ...FILE, parallel: 3, budget_usd: 12 }));

    expect({ id: plan.id, count: plan.count, cells: plan.cells.length, estimate: plan.estimate }).toEqual({
      id: "alpha",
      count: 8,
      cells: 8,
      estimate: { waves: 3, maxCostUsd: 12, unpriced: ["claude-sonnet-5-5", "gpt-6"] },
    });
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("names the arm models that no agent prices, once each and in arm order", () => {
    const arms = [{ model: "gpt-6", effort: "low" }, { model: "gpt-6", effort: "high" }, { model: "claude-sonnet-5-5" }, { model: "priced" }];
    const plan = planOf(experimentSchema.parse({ ...FILE, arms }), new Set(["priced"]));

    expect(plan.estimate.unpriced).toEqual(["gpt-6", "claude-sonnet-5-5"]);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("estimates each arm as the mean cost of earlier cells with its model and effort times its cells, and names the arms without any", () => {
    const arms = [{ model: "haiku" }, { model: "gpt-6", effort: "low" }, { model: "gpt-6", effort: "high" }];
    const earlier = [
      { model: "haiku", costUsd: 0.2 },
      { model: "haiku", costUsd: 0.4 },
      { model: "gpt-6", effort: "low", costUsd: 1 },
    ];
    const { estimate } = planOf(experimentSchema.parse({ ...FILE, arms, replicates: 2 }), new Set(), earlier);

    expect({ costUsd: estimate.costUsd, noEstimate: estimate.noEstimate }).toEqual({ costUsd: 0.3 * 4 + 1 * 4, noEstimate: ["gpt-6-high"] });
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#cell
  it("leaves costUsd out when no arm has an earlier cell", () => {
    const { estimate } = planOf(experimentSchema.parse(FILE), new Set(), []);

    expect(estimate).toEqual({ waves: 8, maxCostUsd: 10, unpriced: ["claude-sonnet-5-5", "gpt-6"], noEstimate: ["claude-sonnet-5-5", "gpt-6-high"] });
  });
});

describe("writePlan", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#stored
  it("writes plan.json and a .gitignore that keeps transcripts and diffs out of git, without touching experiment.json", () => {
    const pack = mkdtempSync(join(tmpdir(), "experiment-plan-"));
    const folder = join(pack, "experiments", "alpha");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "experiment.json"), "kept");

    writePlan(pack, experimentSchema.parse(FILE));

    expect({
      plan: JSON.parse(readFileSync(join(folder, "plan.json"), "utf8")).count,
      ignore: readFileSync(join(folder, ".gitignore"), "utf8"),
      experiment: readFileSync(join(folder, "experiment.json"), "utf8"),
    }).toEqual({ plan: 8, ignore: "transcript.jsonl\ndiff.patch\n", experiment: "kept" });
    rmSync(pack, { recursive: true });
  });
});

describe("validateExperiment", () => {
  const collection = {
    "review-loop": {
      draft: { kind: "agent" as const, outcomes: [], needs: [{ name: "ticket" }, { name: "repo" }, { name: "notes", optional: true }] },
      review: { kind: "human" as const, outcomes: [], needs: [] },
    },
  };
  const needs = { ticket: { file: "t.md" }, repo: { git: "subject" } };
  const valid = { ...FILE, tasks: [{ ...FILE.tasks[0], needs }] };

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#experiment-file
  it("names each way the file disagrees with the open collection, and passes a file that agrees", () => {
    const problems = (changes: object) => validateExperiment(experimentSchema.parse({ ...valid, ...changes }), collection);

    expect({
      valid: problems({}),
      missingLine: problems({ line: "gone" }),
      missingStation: problems({ station: "nope" }),
      human: problems({ station: "review" }),
      replicates: problems({ replicates: 0 }),
      duplicate: problems({ tasks: [valid.tasks[0], valid.tasks[0]] }),
      undeclared: problems({ tasks: [{ ...valid.tasks[0], needs: { ...needs, extra: { file: "x" } } }] }),
      required: problems({ tasks: [{ ...valid.tasks[0], needs: { ticket: { file: "t.md" } } }] }),
    }).toEqual({
      valid: [],
      missingLine: ["line gone is missing from the pack"],
      missingStation: ["station nope is not on line review-loop"],
      human: ["station review is a human station"],
      replicates: ["replicates must be at least 1"],
      duplicate: ["task id t-1 is used twice"],
      undeclared: ["task t-1 gives need extra, which station draft does not declare"],
      required: ["task t-1 does not give need repo, which station draft requires"],
    });
  });
});

describe("acceptance problems", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#experiment-file
  it("names a task with acceptance files and no reference_sha, no acceptance_command, or a file missing from reference_sha", () => {
    const repo = mkdtempSync(join(tmpdir(), "reference-"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo, encoding: "utf8" }).trim();

    git("init", "-q");
    writeFileSync(join(repo, "a.test.ts"), "x");
    git("add", "a.test.ts");
    git("commit", "-q", "-m", "ref");
    const ref = git("rev-parse", "HEAD");
    const collection = { "review-loop": { draft: { kind: "agent" as const, outcomes: [], needs: [] } } };
    const spec = (command: string | undefined, task: object) =>
      experimentSchema.parse({ ...FILE, subject: { repo, acceptance_command: command }, tasks: [{ id: "t", start_sha: ref, needs: {}, ...task }] });
    const problems = (command: string | undefined, task: object) => [...validateExperiment(spec(command, task), collection), ...shaProblemsOf(spec(command, task))];

    expect({
      noRef: problems("true", { acceptance: ["a.test.ts"] }),
      noCommand: problems(undefined, { reference_sha: ref, acceptance: ["a.test.ts"] }),
      missing: problems("true", { reference_sha: ref, acceptance: ["gone.test.ts"] }),
      fine: problems("true", { reference_sha: ref, acceptance: ["a.test.ts"] }),
    }).toEqual({
      noRef: ["task t has acceptance files and no reference_sha to take them from"],
      noCommand: ["task t has acceptance files and the subject has no acceptance_command"],
      missing: [`task t acceptance file gone.test.ts is not in ${ref}`],
      fine: [],
    });
    rmSync(repo, { recursive: true });
  });
});

describe("acceptance files of a reference_sha", () => {
  it("names a blank path, a folder, a path outside the repository and a missing file, passes one with a space, and asks git once for them all", () => {
    const repo = mkdtempSync(join(tmpdir(), "reference-files-"));
    const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const git = (...args: string[]) => execFileSync(realGit, ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

    git("init", "-q");
    mkdirSync(join(repo, "test"));
    writeFileSync(join(repo, "test", "a b.test.ts"), "x");
    git("add", ".");
    git("commit", "-q", "-m", "ref");
    const ref = git("rev-parse", "HEAD");
    const bin = mkdtempSync(join(tmpdir(), "git-counter-"));
    const log = join(bin, "starts.log");

    writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$*" >> ${log}\nexec ${realGit} "$@"\n`, { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    const tasks = ["", "test", "../x", "gone.test.ts", "test/a b.test.ts"].map((file, index) => ({ id: `t-${index}`, start_sha: ref, reference_sha: ref, needs: {}, acceptance: [file] }));
    const problems = shaProblemsOf(experimentSchema.parse({ ...FILE, subject: { repo }, tasks }));
    const calls = readFileSync(log, "utf8").match(/\n/g)?.length;

    vi.unstubAllEnvs();
    expect({ problems, calls }).toEqual({
      problems: [`task t-0 acceptance file  is not in ${ref}`, `task t-1 acceptance file test is not in ${ref}`, `task t-2 acceptance file ../x is not in ${ref}`, `task t-3 acceptance file gone.test.ts is not in ${ref}`],
      calls: 2,
    });
  });
});

describe("shaProblemsOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#experiment-file
  it("names a start_sha that is not a commit of the subject repository", () => {
    const repo = mkdtempSync(join(tmpdir(), "subject-"));
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "start");
    const real = git("rev-parse", "HEAD");
    const experiment = (...shas: string[]) =>
      experimentSchema.parse({ ...FILE, subject: { repo }, tasks: shas.map((sha, index) => ({ id: `t-${index}`, start_sha: sha, needs: {} })) });

    expect({ real: shaProblemsOf(experiment(real)), unknown: shaProblemsOf(experiment(real, SHA)), noRepo: shaProblemsOf({ ...experiment(real), subject: { repo: "~/no/such/repo", checks: [] } }) }).toEqual({
      real: [],
      unknown: [`task t-1 start_sha ${SHA} is not in ${repo}`],
      noRepo: [`task t-0 start_sha ${real} is not in ~/no/such/repo`],
    });
    rmSync(repo, { recursive: true });
  });

  it("names only the unknown sha among 3 tasks, asking git once", () => {
    const repo = mkdtempSync(join(tmpdir(), "subject-"));
    const bin = mkdtempSync(join(tmpdir(), "git-counter-"));
    const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    execFileSync(realGit, ["-C", repo, "init", "-q"]);
    execFileSync(realGit, ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start"]);
    const log = join(bin, "starts.log");
    writeFileSync(join(bin, "git"), `#!/bin/sh\necho start >> ${log}\nexec ${realGit} "$@"\n`);
    chmodSync(join(bin, "git"), 0o755);
    appendFileSync(log, "");
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);

    const real = execFileSync(realGit, ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const unknown = "0".repeat(40);
    const problems = shaProblemsOf(
      experimentSchema.parse({ ...FILE, subject: { repo }, tasks: [real, real, unknown].map((sha, index) => ({ id: `t-${index}`, start_sha: sha, needs: {} })) }),
    );
    const starts = readFileSync(log, "utf8").trim().split("\n");
    vi.unstubAllEnvs();
    rmSync(repo, { recursive: true });
    rmSync(bin, { recursive: true });

    expect({ problems, gitStarts: starts.length }).toEqual({ problems: [`task t-2 start_sha ${unknown} is not in ${repo}`], gitStarts: 1 });
  });

  it("names a start_sha of two lines beside a real commit, and nothing for no tasks", () => {
    const repo = mkdtempSync(join(tmpdir(), "subject-"));

    execFileSync("git", ["-C", repo, "init", "-q"]);
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start"]);
    const head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const twoLines = `${SHA}\n${SHA}`;
    const checked = (shas: string[]) =>
      shaProblemsOf(experimentSchema.parse({ ...FILE, subject: { repo }, tasks: shas.map((sha, index) => ({ id: `t-${index}`, start_sha: sha, needs: {} })) }));
    const problems = { twoLines: checked([twoLines, head]), noTasks: checked([]) };

    rmSync(repo, { recursive: true });

    expect(problems).toEqual({ twoLines: [`task t-0 start_sha ${twoLines} is not in ${repo}`], noTasks: [] });
  });
});

describe("experimentSchema judge", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#judge
  it("accepts a file with no judge and a judge with an effort", () => {
    expect({
      none: experimentSchema.parse({ ...FILE, judge: undefined }).judge,
      effort: experimentSchema.parse({ ...FILE, judge: { model: "claude-opus-5-5", effort: "high" } }).judge,
    }).toEqual({ none: undefined, effort: { model: "claude-opus-5-5", effort: "high" } });
  });
});
