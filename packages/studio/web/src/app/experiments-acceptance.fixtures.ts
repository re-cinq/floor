import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { agentMarkdown, lineYaml } from "../../../src/backend/collection-view.fixtures";

const REVIEW_LOOP_YAML = `line:
  id: review-loop
  entry: draft
  exit: done
  args:
    ticket:
      kind: file
      subject: true
  nodes:
    - id: draft
      station: draft-writer
    - id: polish
      station: polisher
    - id: review
      station: reviewer
    - id: done
  edges:
    - from: draft
      to: polish
      on: success
    - from: polish
      to: review
      on: success
    - from: review
      to: done
      on: approved
    - from: review
      to: draft
      on: changes_requested
      iteration_max: 3
stations:
  draft-writer:
    description: Drafts the work from the ticket and repo.
    kind: agent
    agent_definition: draft-writer
    outcomes: [success]
    needs:
      - name: ticket
        kind: file
      - name: repo
        kind: git
    produces:
      - name: draft
        kind: file
        path: draft.md
  polisher:
    description: Polishes the draft before review.
    kind: agent
    agent_definition: draft-writer
    outcomes: [success]
    needs:
      - name: draft
        kind: file
    produces: []
  reviewer:
    description: A human reviews the draft.
    kind: human
    outcomes: [approved, changes_requested]
    needs:
      - name: draft
        kind: file
    produces: []
`;

export const EXPERIMENTS_COLLECTION: CollectionFile[] = [
  { path: "review-loop/assembly-line.yaml", text: REVIEW_LOOP_YAML },
  { path: "review-loop/agents/draft-writer.md", text: agentMarkdown("Draft {ticket}.") },
  { path: "flow/assembly-line.yaml", text: lineYaml("flow", "worker") },
  { path: "flow/agents/worker.md", text: agentMarkdown("Work {ticket}.") },
];

const scratchRepos: string[] = [];

export function cleanScratchRepos(): void {
  for (const folder of scratchRepos.splice(0)) rmSync(folder, { recursive: true, force: true });
}

export function createGitSubjectRepo(): { repoPath: string; commitSha: string } {
  const repoPath = mkdtempSync(join(tmpdir(), "floor-exp-repo-"));

  scratchRepos.push(repoPath);
  execFileSync("git", ["init"], { cwd: repoPath });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "init"], { cwd: repoPath });
  const commitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoPath, encoding: "utf8" }).trim();

  return { repoPath, commitSha };
}

export interface TaskSeed {
  id: string;
  startSha: string;
  needs: Record<string, unknown>;
}

export interface ExperimentSeed {
  id: string;
  line?: string;
  station?: string;
  repoPath: string;
  commitSha: string;
  replicates?: number;
  arms?: { model: string; effort?: string }[];
  tasks?: TaskSeed[];
}

export function writeExperimentFile(dir: string, seed: ExperimentSeed): string {
  const folder = join(dir, "experiments", seed.id);
  const taskList = seed.tasks ?? defaultTasks(seed.commitSha);
  const filePath = join(folder, "experiment.json");

  writeTaskInputs(folder, taskList);
  mkdirSync(folder, { recursive: true });
  writeFileSync(filePath, JSON.stringify(buildPayload(seed, taskList), null, 2));

  return filePath;
}

function defaultTasks(commitSha: string): TaskSeed[] {
  return [{ id: "t-1", startSha: commitSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } } }];
}

function writeTaskInputs(folder: string, taskList: TaskSeed[]): void {
  for (const task of taskList) {
    const taskFile = join(folder, "tasks", `${task.id}.md`);

    mkdirSync(dirname(taskFile), { recursive: true });
    writeFileSync(taskFile, `# Task ${task.id}`);
  }
}

function buildPayload(seed: ExperimentSeed, taskList: TaskSeed[]) {
  return {
    id: seed.id,
    line: seed.line ?? "review-loop",
    station: seed.station ?? "draft",
    runs_on: "local",
    subject: { repo: seed.repoPath, setup: "npm ci", checks: [{ name: "test", command: "npm test", timeout_minutes: 15 }] },
    tasks: taskList.map((task) => ({ id: task.id, start_sha: task.startSha, needs: task.needs })),
    arms: seed.arms ?? [{ model: "claude-sonnet-5-5" }],
    replicates: seed.replicates ?? 1,
    parallel: 1,
    budget_usd: 10,
    judge: { model: "claude-opus-5-5" },
  };
}
