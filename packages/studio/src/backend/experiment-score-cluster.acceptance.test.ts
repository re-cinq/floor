import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CellResult } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { NEWLINE, packHashOf, sendRequest } from "./experiment-run-cell.fixtures.js";
import {
  CLUSTER_FLOOR_NAME,
  CLUSTER_ID,
  REMOTE_REPO_URL,
  reportVisit,
  runAndClaimClusterCell,
  waitForCellFrame,
} from "./experiment-run-cell-cluster.fixtures.js";
import {
  ARM_MODEL,
  JUDGE_MODEL,
  branchForVisit,
  cleanupClusterRig,
  createBareSubjectRemote,
  gitWithEnv,
  openScorableClusterRig,
  pushFixCommit,
  pushUnrelatedCommit,
  readJson,
  readJsonIfPresent,
  remoteBranchesOf,
  retryResultsAfterFetchFailure,
  runLocalComparisonCell,
  runStandardClusterCell,
  writeScorableExperiment,
} from "./experiment-score-cluster.fixtures.js";
import { cellCheckoutFolderOf } from "./experiments/cell-checkout.js";
import { cellsRootOf } from "./experiments/cells-root.js";

const SCORE_FILE_NAMES = ["diff.patch", "reference.json", "checks.json", "acceptance.json", "judge.json"] as const;

const scratches: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

afterEach(() => cleanupClusterRig(scratches, cleanups));

function versionOf(cell: Record<string, unknown>): string {
  return (cell.fingerprint as CellResult["fingerprint"]).station_version;
}

function storedAlphaFolder(dir: string, cell: Record<string, unknown>) {
  const folder = cellFolderOf(dir, "alpha", versionOf(cell), { task: "t-1", arm: ARM_MODEL, replicate: 1 });

  return { folder, stored: readJson(join(folder, "cell.json")) };
}

function existingScoreFiles(folder: string): string[] {
  return SCORE_FILE_NAMES.filter((name) => existsSync(join(folder, name)));
}

function normalizeChecks(checksJson: Record<string, unknown> | undefined) {
  const entries = (checksJson?.checks as Array<Record<string, unknown>> | undefined) ?? [];

  return entries.map(({ name, passed, timed_out: timedOut, exit_code: exitCode }) => ({ name, passed, timedOut, exitCode }));
}

function normalizeAcceptance(acceptanceJson: Record<string, unknown> | undefined) {
  if (!acceptanceJson) return undefined;

  return {
    red_on_base: acceptanceJson.red_on_base,
    green_after: acceptanceJson.green_after,
    passed: acceptanceJson.passed,
    timed_out: acceptanceJson.timed_out,
  };
}

function applyPatchToStart(bareRepo: string, startSha: string, patchFile: string): string {
  const applied = mkdtempSync(join(tmpdir(), "floor-cluster-patch-"));

  scratches.push(applied);
  gitWithEnv(applied, ["init", "-q"]);
  gitWithEnv(applied, ["fetch", "-q", bareRepo, startSha]);
  gitWithEnv(applied, ["checkout", "-q", "FETCH_HEAD"]);
  gitWithEnv(applied, ["apply", patchFile]);

  return readFileSync(join(applied, "app.txt"), "utf8");
}

describe("Cluster cell scoring and branch cleanup", () => {
  it("fetches the pushed branch, scores checks, acceptance, reference, judge, and diff.patch matching a local cell, keeps the checkout, and deletes the remote branch", async () => {
    const remote = createBareSubjectRemote(scratches);
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo);
    const shared = {
      startSha: remote.startSha,
      referenceSha: remote.referenceSha,
      checks: [{ name: "has-app", command: "test -f app.txt" }],
      acceptance: ["accept.sh"],
      acceptanceCommand: "sh {files}",
      judgeModel: JUDGE_MODEL,
    };

    writeScorableExperiment(rig.dir, { id: "alpha", runsOn: { floor: CLUSTER_FLOOR_NAME, cluster: CLUSTER_ID }, repo: REMOTE_REPO_URL, ...shared });
    writeScorableExperiment(rig.dir, { id: "local-alpha", runsOn: "local", repo: remote.bareRepo, ...shared });

    const { claimed } = await runAndClaimClusterCell(rig, { id: "cl-1", experimentId: "alpha", task: "t-1", arm: ARM_MODEL });
    const branch = await branchForVisit(rig.floorRig, claimed.visitId);

    pushFixCommit(remote, branch);
    await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });
    const clusterCell = await waitForCellFrame(rig.client, "alpha");
    const localCell = await runLocalComparisonCell(rig, "local-alpha", "loc-1");

    const clusterFolder = cellFolderOf(rig.dir, "alpha", versionOf(clusterCell), { task: "t-1", arm: ARM_MODEL, replicate: 1 });
    const localFolder = cellFolderOf(rig.dir, "local-alpha", versionOf(localCell), { task: "t-1", arm: ARM_MODEL, replicate: 1 });
    const checkout = cellCheckoutFolderOf({ root: cellsRootOf(rig.dir), experiment: "alpha", version: versionOf(clusterCell), task: "t-1", arm: ARM_MODEL, replicate: 1 });
    const clusterDiff = join(clusterFolder, "diff.patch");

    expect({
      scoreFiles: existingScoreFiles(clusterFolder),
      checksMatch: normalizeChecks(readJsonIfPresent(join(clusterFolder, "checks.json"))),
      expectedChecks: normalizeChecks(readJsonIfPresent(join(localFolder, "checks.json"))),
      acceptanceMatch: normalizeAcceptance(readJsonIfPresent(join(clusterFolder, "acceptance.json"))),
      expectedAcceptance: normalizeAcceptance(readJsonIfPresent(join(localFolder, "acceptance.json"))),
      reference: readJsonIfPresent(join(clusterFolder, "reference.json")),
      expectedReference: readJsonIfPresent(join(localFolder, "reference.json")),
      judge: readJsonIfPresent(join(clusterFolder, "judge.json")),
      expectedJudge: readJsonIfPresent(join(localFolder, "judge.json")),
      patchedApp: existsSync(clusterDiff) ? applyPatchToStart(remote.bareRepo, remote.startSha, clusterDiff) : undefined,
      checkoutKept: existsSync(checkout),
      remoteBranches: remoteBranchesOf(remote.bareRepo),
      cacheHashPresent: Boolean(packHashOf(rig.dir)),
    }).toEqual({
      scoreFiles: [...SCORE_FILE_NAMES],
      checksMatch: [{ name: "has-app", passed: true, timedOut: false, exitCode: 0 }],
      expectedChecks: [{ name: "has-app", passed: true, timedOut: false, exitCode: 0 }],
      acceptanceMatch: { red_on_base: true, green_after: true, passed: true, timed_out: false },
      expectedAcceptance: { red_on_base: true, green_after: true, passed: true, timed_out: false },
      reference: readJsonIfPresent(join(localFolder, "reference.json")),
      expectedReference: readJsonIfPresent(join(localFolder, "reference.json")),
      judge: readJsonIfPresent(join(clusterFolder, "judge.json")),
      expectedJudge: readJsonIfPresent(join(localFolder, "judge.json")),
      patchedApp: `fixed${NEWLINE}`,
      checkoutKept: true,
      remoteBranches: ["main", "ref"],
      cacheHashPresent: true,
    });
  });

  it("keeps all scores and records cleanup_error in cell.json when the remote refuses branch deletion", async () => {
    const remote = createBareSubjectRemote(scratches, { refuseDelete: true });
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo);
    const { branch, cell } = await runStandardClusterCell(rig, remote, { reqId: "cl-2", prepareBranch: (target) => pushFixCommit(remote, target) });
    const { folder, stored } = storedAlphaFolder(rig.dir, cell);

    expect({
      state: stored.state,
      hasReference: stored.reference !== undefined,
      cleanupError: stored.cleanup_error,
      scoreFiles: existingScoreFiles(folder),
      branchStillOnRemote: remoteBranchesOf(remote.bareRepo).includes(branch),
    }).toEqual({
      state: "done",
      hasReference: true,
      cleanupError: expect.stringContaining("delete refused by remote policy"),
      scoreFiles: ["diff.patch", "reference.json", "checks.json"],
      branchStillOnRemote: true,
    });
  });

  it("turns an unpushed cell into an error cell naming the branch with no score files written", async () => {
    const remote = createBareSubjectRemote(scratches);
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo);
    const { branch, cell } = await runStandardClusterCell(rig, remote, { reqId: "cl-3" });
    const { folder, stored } = storedAlphaFolder(rig.dir, cell);
    const results = await sendRequest(rig.client, { id: "res-3", type: "experiment.results", experiment_id: "alpha" });
    const summaryArms = ((results.result as { summary: { arms: Array<Record<string, unknown>> } }).summary).arms;

    expect({
      frameState: cell.state,
      frameReason: cell.reason,
      frameOutcome: cell.outcome,
      storedState: stored.state,
      storedReason: stored.reason,
      scoreFiles: existingScoreFiles(folder),
      summaryCounts: summaryArms.map(({ cells, errors, working }) => ({ cells, errors, working })),
    }).toEqual({
      frameState: "error",
      frameReason: `the agent pushed no branch ${branch}`,
      frameOutcome: undefined,
      storedState: "error",
      storedReason: `the agent pushed no branch ${branch}`,
      scoreFiles: [],
      summaryCounts: [{ cells: 0, errors: 1, working: 0 }],
    });
  });

  it("keeps a cell done with score_error naming start_sha and writes no score files when the pushed branch does not contain start_sha", async () => {
    const remote = createBareSubjectRemote(scratches);
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo);
    const { cell } = await runStandardClusterCell(rig, remote, { reqId: "cl-4", prepareBranch: (target) => pushUnrelatedCommit(scratches, remote.bareRepo, target) });
    const { folder, stored } = storedAlphaFolder(rig.dir, cell);

    expect({
      frameState: cell.state,
      frameScoreError: cell.score_error,
      storedState: stored.state,
      storedScoreError: stored.score_error,
      scoreFiles: existingScoreFiles(folder),
    }).toEqual({
      frameState: "done",
      frameScoreError: `the pushed branch does not start at ${remote.startSha}`,
      storedState: "done",
      storedScoreError: `the pushed branch does not start at ${remote.startSha}`,
      scoreFiles: [],
    });
  });

  it("leaves a branch that does not contain start_sha on the remote, unscored, after the next experiment.results", async () => {
    const remote = createBareSubjectRemote(scratches);
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo);
    const { branch, cell } = await runStandardClusterCell(rig, remote, { reqId: "cl-6", prepareBranch: (target) => pushUnrelatedCommit(scratches, remote.bareRepo, target) });
    const { folder } = storedAlphaFolder(rig.dir, cell);

    await sendRequest(rig.client, { id: "res-6", type: "experiment.results", experiment_id: "alpha" });
    const afterRead = await sendRequest(rig.client, { id: "res-6b", type: "experiment.results", experiment_id: "alpha" });
    const stored = readJson(join(folder, "cell.json"));

    expect({
      branchStillOnRemote: remoteBranchesOf(remote.bareRepo).includes(branch),
      storedScoreError: stored.score_error,
      cleanupError: stored.cleanup_error,
      hasReference: stored.reference !== undefined,
      scoreFiles: existingScoreFiles(folder),
      cells: (afterRead.result as { cells: Array<Record<string, unknown>> }).cells.map((each) => ({ state: each.state, scoreError: each.score_error })),
    }).toEqual({
      branchStillOnRemote: true,
      storedScoreError: `the pushed branch does not start at ${remote.startSha}`,
      cleanupError: undefined,
      hasReference: false,
      scoreFiles: [],
      cells: [{ state: "done", scoreError: `the pushed branch does not start at ${remote.startSha}` }],
    });
  });

  it("keeps the fetched checkout of a scored cell whose branch is gone when experiment.results finds a score_error on it", async () => {
    const remote = createBareSubjectRemote(scratches);
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo);
    const { branch, cell } = await runStandardClusterCell(rig, remote, { reqId: "cl-7", prepareBranch: (target) => pushFixCommit(remote, target) });
    const { folder, stored } = storedAlphaFolder(rig.dir, cell);
    const checkout = cellCheckoutFolderOf({ root: cellsRootOf(rig.dir), experiment: "alpha", version: versionOf(cell), task: "t-1", arm: ARM_MODEL, replicate: 1 });

    writeFileSync(join(folder, "cell.json"), JSON.stringify({ ...stored, score_error: "a scorer failed after the fetch" }, null, 2));
    const { client } = rig;

    await sendRequest(client, { id: "res-7", type: "experiment.results", experiment_id: "alpha" });
    await client.nextOfType("experiment.cell").catch(() => undefined);

    expect({
      branchOnRemote: remoteBranchesOf(remote.bareRepo).includes(branch),
      checkoutApp: readFileSync(join(checkout, "app.txt"), "utf8"),
      checkoutHead: gitWithEnv(checkout, ["rev-parse", "HEAD"]) === remote.startSha,
    }).toEqual({
      branchOnRemote: false,
      checkoutApp: `fixed${NEWLINE}`,
      checkoutHead: false,
    });
  });

  it("records score_error when fetch fails once, then scores the cell once and deletes the branch on the next experiment.results", async () => {
    const remote = createBareSubjectRemote(scratches);
    const failFetchFlag = join(mkdtempSync(join(tmpdir(), "floor-cluster-fail-")), "fail-once");
    const checkLog = join(mkdtempSync(join(tmpdir(), "floor-cluster-checklog-")), "runs.log");

    scratches.push(join(failFetchFlag, ".."), join(checkLog, ".."));
    const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo, { failFetchFlag });
    const { branch, cell: initialCell } = await runStandardClusterCell(rig, remote, {
      reqId: "cl-5",
      checks: [{ name: "track", command: `echo ran >> '${checkLog}'` }],
      prepareBranch: (target) => {
        pushFixCommit(remote, target);
        writeFileSync(failFetchFlag, "1");
      },
    });
    const folder = cellFolderOf(rig.dir, "alpha", versionOf(initialCell), { task: "t-1", arm: ARM_MODEL, replicate: 1 });
    const initial = {
      state: initialCell.state,
      scoreError: initialCell.score_error,
      scoreFiles: existingScoreFiles(folder),
      branchStillPresent: remoteBranchesOf(remote.bareRepo).includes(branch),
    };
    const late = await retryResultsAfterFetchFailure(rig, remote, folder, { checkLog, hadScoreError: initialCell.score_error !== undefined });

    expect({ initial, scoreFilesAfter: existingScoreFiles(folder), ...late }).toEqual({
      initial: {
        state: "done",
        scoreError: expect.stringContaining("simulated fetch failure"),
        scoreFiles: [],
        branchStillPresent: true,
      },
      lateState: "done",
      lateScoreError: undefined,
      lateHasReference: true,
      storedScoreError: undefined,
      storedHasReference: true,
      scoreFilesAfter: ["diff.patch", "reference.json", "checks.json"],
      checkRuns: ["ran"],
      remoteBranchesAfter: ["main", "ref"],
      afterCells: [{ hasReference: true, scoreError: undefined }],
    });
  });
});
