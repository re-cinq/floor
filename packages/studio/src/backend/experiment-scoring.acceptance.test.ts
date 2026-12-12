import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NEWLINE,
  cellCollectionFiles,
  experimentSpec,
  gitIn,
  isolatedCellEnv,
  openExperimentStudio,
  packHashOf,
  sendRequest,
  writeExperimentSetup,
} from "./experiment-run-cell.fixtures.js";
import { closeStartedStudios, type Client } from "./studio.fixtures.js";

const UNKNOWN_SHA = "c".repeat(40);
const scratches: string[] = [];

function scoringCollectionFiles() {
  return cellCollectionFiles().map((file) =>
    file.path === "flow/assembly-line.yaml" ? { ...file, text: file.text.replace("outcomes: [success, failed]", "outcomes: [success, changes_requested]") } : file,
  );
}

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
  await closeStartedStudios();
});

function createRepoWithFiles(files: Record<string, string | Buffer>): { repo: string; startSha: string } {
  const repo = mkdtempSync(join(tmpdir(), "studio-score-repo-"));

  scratches.push(repo);
  gitIn(repo, ["init", "-q"]);
  commitFilesInRepo(repo, files, "seed");

  return { repo, startSha: gitIn(repo, ["rev-parse", "HEAD"]) };
}

function commitFilesInRepo(repo: string, files: Record<string, string | Buffer>, message: string): string {
  for (const [relativePath, content] of Object.entries(files)) {
    const target = join(repo, relativePath);

    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }

  gitIn(repo, ["add", ...Object.keys(files)]);
  gitIn(repo, ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "-m", message]);

  return gitIn(repo, ["rev-parse", "HEAD"]);
}

function createBranchCommit(repo: string, baseSha: string, branch: string, files: Record<string, string | Buffer>): string {
  const originalBranch = gitIn(repo, ["rev-parse", "--abbrev-ref", "HEAD"]);

  gitIn(repo, ["checkout", "-q", "-b", branch, baseSha]);
  const refSha = commitFilesInRepo(repo, files, `reference-${branch}`);

  gitIn(repo, ["checkout", "-q", originalBranch]);

  return refSha;
}

async function runCellForTask(client: Client, target: { experimentId: string; task: string; arm: string; reqId: string }) {
  const reply = await sendRequest(client, { id: target.reqId, type: "experiment.run_cell", experiment_id: target.experimentId, task: target.task, arm: target.arm, replicate: 1, permission: "acceptEdits" });

  if (reply.type !== "result") throw new Error(`experiment.run_cell refused: ${String(reply.reason)}`);

  for (;;) {
    const frame = await client.next();

    if (String(frame.type) === "experiment.cell") return frame.cell as Record<string, unknown>;
  }
}

function cellFolderOf(dir: string, target: { experimentId: string; cell: Record<string, unknown>; task: string; arm: string }): string {
  const version = String((target.cell.fingerprint as Record<string, unknown>).station_version);

  return join(dir, "experiments", target.experimentId, "cells", version, target.task, target.arm, "rep-1");
}

function checkoutDirOf(cacheDir: string, dir: string, target: { experimentId: string; cell: Record<string, unknown>; task: string; arm: string }): string {
  const version = String((target.cell.fingerprint as Record<string, unknown>).station_version);

  return join(cacheDir, "floor-studio", "cells", packHashOf(dir), target.experimentId, version, target.task, target.arm, "rep-1");
}

function hasCommit(repo: string, sha: string): boolean {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: repo, stdio: "ignore" });
  } catch {
    return false;
  }

  return true;
}

function applyPatchToNewTree(repo: string, startSha: string, patchPath: string): string {
  const applied = mkdtempSync(join(tmpdir(), "studio-applied-"));

  scratches.push(applied);
  execFileSync("git", ["clone", "-q", "--no-checkout", repo, applied]);
  execFileSync("git", ["-C", applied, "checkout", "-q", startSha]);
  execFileSync("git", ["-C", applied, "apply", "--binary", patchPath]);

  return applied;
}

function taskSpec(id: string, startSha: string, extra: Record<string, unknown> = {}) {
  return { id, start_sha: startSha, needs: { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" }, note: { value: "hello" } }, ...extra };
}

describe("experiment cell scoring: diff.patch, reference.json, and expected_outcome", () => {
  it("writes diff.patch from start_sha covering committed, edited, and untracked files while excluding ignored files and keeping checkout index unchanged", async () => {
    const env = isolatedCellEnv(scratches, "");
    const statusBeforeFile = join(env.scratch, "status-before.txt");
    const okLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });

    writeFileSync(
      join(env.scratch, "bin", "claude"),
      [
        "#!/bin/sh",
        'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
        `printf 'committed%s' '${NEWLINE}' > repo/committed.txt`,
        "git -C repo add committed.txt",
        'git -C repo -c user.name=Agent -c user.email=agent@example.com commit -q -m "agent commit"',
        `printf 'after%s' '${NEWLINE}' > repo/tracked.txt`,
        `printf 'created%s' '${NEWLINE}' > repo/created.txt`,
        `printf 'secret%s' '${NEWLINE}' > repo/secret.ignored`,
        `git -C repo status --porcelain > '${statusBeforeFile}'`,
        `printf 'draft%s' '${NEWLINE}' > draft.md`,
        `printf '%s%s' '${okLine}' '${NEWLINE}'`,
        "",
      ].join(NEWLINE),
      { mode: 0o755 },
    );

    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}`, "tracked.txt": `before${NEWLINE}`, ".gitignore": `*.ignored${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(scoringCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(dir, "patch-exp", experimentSpec(repo, startSha));
    await sendRequest(client, { id: "p1", type: "experiment.plan", experiment_id: "patch-exp" });
    const cell = await runCellForTask(client, { experimentId: "patch-exp", task: "t-1", arm: "claude-haiku-5-5", reqId: "r1" });
    const cellFolder = cellFolderOf(dir, { experimentId: "patch-exp", cell, task: "t-1", arm: "claude-haiku-5-5" });
    const patchPath = join(cellFolder, "diff.patch");
    const checkoutDir = checkoutDirOf(env.cacheDir, dir, { experimentId: "patch-exp", cell, task: "t-1", arm: "claude-haiku-5-5" });
    const appliedTree = applyPatchToNewTree(repo, startSha, patchPath);

    expect({
      state: cell.state,
      hasReferenceKey: "reference" in cell,
      hasOutcomeMatchesKey: "outcome_matches" in cell,
      patchExists: existsSync(patchPath),
      referenceExists: existsSync(join(cellFolder, "reference.json")),
      patchMentionsIgnored: readFileSync(patchPath, "utf8").includes("secret.ignored"),
      gitignoreHasPatch: readFileSync(join(dir, "experiments", "patch-exp", ".gitignore"), "utf8").includes("diff.patch"),
      statusUnchanged: execFileSync("git", ["-C", checkoutDir, "status", "--porcelain"], { encoding: "utf8" }) === readFileSync(statusBeforeFile, "utf8"),
      appliedCommitted: readFileSync(join(appliedTree, "committed.txt"), "utf8"),
      appliedTracked: readFileSync(join(appliedTree, "tracked.txt"), "utf8"),
      appliedCreated: readFileSync(join(appliedTree, "created.txt"), "utf8"),
      appliedIgnoredExists: existsSync(join(appliedTree, "secret.ignored")),
    }).toEqual({
      state: "done",
      hasReferenceKey: false,
      hasOutcomeMatchesKey: false,
      patchExists: true,
      referenceExists: false,
      patchMentionsIgnored: false,
      gitignoreHasPatch: true,
      statusUnchanged: true,
      appliedCommitted: `committed${NEWLINE}`,
      appliedTracked: `after${NEWLINE}`,
      appliedCreated: `created${NEWLINE}`,
      appliedIgnoredExists: false,
    });
  });

  it("writes reference.json with sorted files, jaccard_files (1/3, 1, 0), binary line counts, renames, and never fetches reference_sha into checkout", async () => {
    const env = isolatedCellEnv(scratches, "");
    const okLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
    const binaryTarget = join(env.scratch, "new-binary.bin");

    writeFileSync(binaryTarget, Buffer.from([0, 9, 8, 0]));
    writeFileSync(
      join(env.scratch, "bin", "claude"),
      [
        "#!/bin/sh",
        'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
        `printf 'draft%s' '${NEWLINE}' > draft.md`,
        'if [ -f repo/.mode-overlap ]; then',
        `  printf 'b0%sb1%s' '${NEWLINE}' '${NEWLINE}' > repo/b.txt`,
        `  printf 'a0%sa1%s' '${NEWLINE}' '${NEWLINE}' > repo/a.txt`,
        'elif [ -f repo/.mode-binary ]; then',
        `  cp '${binaryTarget}' repo/img.bin`,
        `  printf 'a0%sa1%s' '${NEWLINE}' '${NEWLINE}' > repo/a.txt`,
        'elif [ -f repo/.mode-rename ]; then',
        "  git -C repo mv old.txt new.txt",
        '  git -C repo -c user.name=Agent -c user.email=agent@example.com commit -q -m "rename"',
        "fi",
        `printf '%s%s' '${okLine}' '${NEWLINE}'`,
        "",
      ].join(NEWLINE),
      { mode: 0o755 },
    );

    const { repo, startSha } = createRepoWithFiles({
      "a.txt": `a0${NEWLINE}`,
      "b.txt": `b0${NEWLINE}`,
      "c.txt": `c0${NEWLINE}`,
      "old.txt": ["line1", "line2", "line3", "line4", "line5", ""].join(NEWLINE),
      "img.bin": Buffer.from([0, 1, 2, 0, 255]),
    });
    const startOverlap = createBranchCommit(repo, startSha, "start-overlap", { ".mode-overlap": "1" });
    const startBinary = createBranchCommit(repo, startSha, "start-binary", { ".mode-binary": "1" });
    const startRename = createBranchCommit(repo, startSha, "start-rename", { ".mode-rename": "1" });
    const refBc = { "c.txt": `c0${NEWLINE}c1${NEWLINE}`, "b.txt": `b0${NEWLINE}b1${NEWLINE}` };
    const refOverlapSha = createBranchCommit(repo, startSha, "ref-bc", refBc);
    const refFromOverlap = createBranchCommit(repo, startOverlap, "ref-from-overlap", refBc);
    const refFromBinary = createBranchCommit(repo, startBinary, "ref-from-binary", refBc);
    const refFromRename = createBranchCommit(repo, startRename, "ref-from-rename", refBc);
    const { dir, client } = await openExperimentStudio(scoringCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(
      dir,
      "ref-exp",
      experimentSpec(repo, startSha, {
        tasks: [
          taskSpec("t-overlap", startOverlap, { reference_sha: refFromOverlap }),
          taskSpec("t-both-empty", startSha, { reference_sha: startSha }),
          taskSpec("t-agent-empty", startSha, { reference_sha: refOverlapSha }),
          taskSpec("t-binary", startBinary, { reference_sha: refFromBinary }),
          taskSpec("t-rename", startRename, { reference_sha: refFromRename }),
        ],
      }),
    );

    const overlapCell = await runCellForTask(client, { experimentId: "ref-exp", task: "t-overlap", arm: "claude-haiku-5-5", reqId: "r-ov" });
    const bothEmptyCell = await runCellForTask(client, { experimentId: "ref-exp", task: "t-both-empty", arm: "claude-haiku-5-5", reqId: "r-be" });
    const agentEmptyCell = await runCellForTask(client, { experimentId: "ref-exp", task: "t-agent-empty", arm: "claude-haiku-5-5", reqId: "r-ae" });
    const binaryCell = await runCellForTask(client, { experimentId: "ref-exp", task: "t-binary", arm: "claude-haiku-5-5", reqId: "r-bin" });
    const renameCell = await runCellForTask(client, { experimentId: "ref-exp", task: "t-rename", arm: "claude-haiku-5-5", reqId: "r-ren" });
    const readRef = (task: string, cell: Record<string, unknown>) =>
      JSON.parse(readFileSync(join(cellFolderOf(dir, { experimentId: "ref-exp", cell, task, arm: "claude-haiku-5-5" }), "reference.json"), "utf8")) as Record<string, unknown>;
    const overlapCheckout = checkoutDirOf(env.cacheDir, dir, { experimentId: "ref-exp", cell: overlapCell, task: "t-overlap", arm: "claude-haiku-5-5" });

    expect({
      overlapRef: readRef("t-overlap", overlapCell),
      overlapCellRef: overlapCell.reference,
      referenceFetchedIntoCheckout: hasCommit(overlapCheckout, refFromOverlap),
      bothEmptyRef: readRef("t-both-empty", bothEmptyCell),
      agentEmptyRef: readRef("t-agent-empty", agentEmptyCell),
      binaryRef: readRef("t-binary", binaryCell),
      renameFiles: readRef("t-rename", renameCell).files,
    }).toEqual({
      overlapRef: { files: ["a.txt", "b.txt"], additions: 2, deletions: 0, reference_files: ["b.txt", "c.txt"], jaccard_files: expect.closeTo(1 / 3, 5) },
      overlapCellRef: expect.objectContaining({ additions: 2, deletions: 0, jaccard_files: expect.closeTo(1 / 3, 5) }),
      referenceFetchedIntoCheckout: false,
      bothEmptyRef: { files: [], additions: 0, deletions: 0, reference_files: [], jaccard_files: 1 },
      agentEmptyRef: { files: [], additions: 0, deletions: 0, reference_files: ["b.txt", "c.txt"], jaccard_files: 0 },
      binaryRef: { files: ["a.txt", "img.bin"], additions: 1, deletions: 0, reference_files: ["b.txt", "c.txt"], jaccard_files: 0 },
      renameFiles: ["new.txt", "old.txt"],
    });
  });

  it("sets outcome_matches on done cells with expected_outcome and omits it on error cells and tasks without expected_outcome", async () => {
    const changesRequestedLine = JSON.stringify({ type: "result", result: ["Changes.", "LORE_NODE_RESULT: changes_requested"].join(NEWLINE) });
    const successLine = JSON.stringify({ type: "result", result: ["Done.", "LORE_NODE_RESULT: success"].join(NEWLINE) });
    const env = isolatedCellEnv(
      scratches,
      [
        "#!/bin/sh",
        'if [ "$1" = "--version" ]; then echo "2.1.0"; exit 0; fi',
        `printf 'draft%s' '${NEWLINE}' > draft.md`,
        'case "$*" in',
        `  *claude-haiku-5-5*) printf '%s%s' '${changesRequestedLine}' '${NEWLINE}' ;;`,
        `  *claude-sonnet-5-5*) printf '%s%s' '${successLine}' '${NEWLINE}' ;;`,
        '  *) echo "Please run /login" >&2; exit 1 ;;',
        "esac",
        "",
      ].join(NEWLINE),
    );
    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(scoringCollectionFiles(), env.runEnv, scratches);

    writeExperimentSetup(
      dir,
      "outcomes-exp",
      experimentSpec(repo, startSha, {
        arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }, { model: "claude-opus-5-5" }],
        tasks: [taskSpec("t-expect", startSha, { expected_outcome: "changes_requested" }), taskSpec("t-plain", startSha)],
      }),
    );

    const matched = await runCellForTask(client, { experimentId: "outcomes-exp", task: "t-expect", arm: "claude-haiku-5-5", reqId: "o1" });
    const mismatched = await runCellForTask(client, { experimentId: "outcomes-exp", task: "t-expect", arm: "claude-sonnet-5-5", reqId: "o2" });
    const errored = await runCellForTask(client, { experimentId: "outcomes-exp", task: "t-expect", arm: "claude-opus-5-5", reqId: "o3" });
    const plain = await runCellForTask(client, { experimentId: "outcomes-exp", task: "t-plain", arm: "claude-haiku-5-5", reqId: "o4" });
    const erroredDisk = JSON.parse(readFileSync(join(cellFolderOf(dir, { experimentId: "outcomes-exp", cell: errored, task: "t-expect", arm: "claude-opus-5-5" }), "cell.json"), "utf8")) as Record<string, unknown>;

    expect({
      matched: { state: matched.state, outcome: matched.outcome, outcome_matches: matched.outcome_matches },
      mismatched: { state: mismatched.state, outcome: mismatched.outcome, outcome_matches: mismatched.outcome_matches },
      errored: { state: errored.state, hasKeyInPush: "outcome_matches" in errored, hasKeyOnDisk: "outcome_matches" in erroredDisk },
      plain: { state: plain.state, hasKey: "outcome_matches" in plain },
    }).toEqual({
      matched: { state: "done", outcome: "changes_requested", outcome_matches: true },
      mismatched: { state: "done", outcome: "success", outcome_matches: false },
      errored: { state: "error", hasKeyInPush: false, hasKeyOnDisk: false },
      plain: { state: "done", hasKey: false },
    });
  });

  it("refuses experiment.plan when reference_sha is missing from repo or expected_outcome is not in station outcomes", async () => {
    const env = isolatedCellEnv(scratches, "");
    const { repo, startSha } = createRepoWithFiles({ "README.md": `seed${NEWLINE}` });
    const { dir, client } = await openExperimentStudio(scoringCollectionFiles(), env.runEnv, scratches);
    const badSpec = experimentSpec(repo, startSha, { tasks: [taskSpec("t-1", startSha, { reference_sha: UNKNOWN_SHA, expected_outcome: "unknown_outcome" })] });

    writeExperimentSetup(dir, "bad-plan", badSpec);
    const validateReply = await sendRequest(client, { id: "v1", type: "experiment.validate", experiment: { id: "bad-plan", ...badSpec } });
    const planReply = await sendRequest(client, { id: "p1", type: "experiment.plan", experiment_id: "bad-plan" });

    expect({ validateReply, planType: planReply.type, planReason: planReply.reason, planExists: existsSync(join(dir, "experiments", "bad-plan", "plan.json")) }).toEqual({
      validateReply: {
        id: "v1",
        type: "result",
        result: { problems: expect.arrayContaining([`task t-1 expects unknown_outcome, which station work does not report`, `task t-1 reference_sha ${UNKNOWN_SHA} is not in ${repo}`]) },
      },
      planType: "refused",
      planReason: expect.stringContaining(`task t-1 reference_sha ${UNKNOWN_SHA} is not in ${repo}`),
      planExists: false,
    });
  });
});
