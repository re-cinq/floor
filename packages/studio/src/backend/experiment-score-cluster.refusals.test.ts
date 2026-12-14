import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CellResult } from "../protocol.js";
import { cellFolderOf } from "./experiment-cell-folder.js";
import { sendRequest } from "./experiment-run-cell.fixtures.js";
import { CLUSTER_FLOOR_NAME, CLUSTER_ID } from "./experiment-run-cell-cluster.fixtures.js";
import {
  ARM_MODEL,
  cleanupClusterRig,
  createBareSubjectRemote,
  openScorableClusterRig,
  pushFixCommit,
  remoteBranchesOf,
  runStandardClusterCell,
  writeScorableExperiment,
  type BareRemote,
  type ScorableClusterRig,
} from "./experiment-score-cluster.fixtures.js";

const SCORE_FILE_NAMES = ["diff.patch", "reference.json", "checks.json", "acceptance.json", "judge.json"] as const;
const RETRY_WAIT_MS = 5000;

const scratches: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

afterEach(() => cleanupClusterRig(scratches, cleanups));

describe("the retry of a cluster cell's branch on experiment.results, for a subject.repo experiment.run_cell refuses", () => {
  it("runs no command an option-like subject.repo names", async () => {
    const remote = createBareSubjectRemote(scratches);
    const { rig, branch, folder } = await clusterCellWithFailedFetch(remote, "cl-r1");
    const marker = join(scratchFolder("floor-cluster-marker-"), "ran");

    repointSubjectRepo(rig.dir, remote, `--upload-pack=touch '${marker}';`);
    await sendRequest(rig.client, { id: "res-r1", type: "experiment.results", experiment_id: "alpha" });
    await nextCellWithin(rig);

    expect({ commandRan: existsSync(marker), branchOnRemote: remoteBranchesOf(remote.bareRepo).includes(branch), scoreFiles: existingScoreFiles(folder) }).toEqual({
      commandRan: false,
      branchOnRemote: true,
      scoreFiles: [],
    });
  });

  it("neither scores nor deletes the branch of a local-path subject.repo", async () => {
    const remote = createBareSubjectRemote(scratches);
    const { rig, branch, folder } = await clusterCellWithFailedFetch(remote, "cl-r2");

    repointSubjectRepo(rig.dir, remote, remote.bareRepo);
    await sendRequest(rig.client, { id: "res-r2", type: "experiment.results", experiment_id: "alpha" });
    await nextCellWithin(rig);

    expect({ branchOnRemote: remoteBranchesOf(remote.bareRepo).includes(branch), scoreFiles: existingScoreFiles(folder) }).toEqual({
      branchOnRemote: true,
      scoreFiles: [],
    });
  });
});

function scratchFolder(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));

  scratches.push(folder);

  return folder;
}

function existingScoreFiles(folder: string): string[] {
  return SCORE_FILE_NAMES.filter((name) => existsSync(join(folder, name)));
}

async function clusterCellWithFailedFetch(remote: BareRemote, reqId: string): Promise<{ rig: ScorableClusterRig; branch: string; folder: string }> {
  const failFetchFlag = join(scratchFolder("floor-cluster-fail-"), "fail-once");
  const rig = await openScorableClusterRig(scratches, cleanups, remote.bareRepo, { failFetchFlag });
  const { branch, cell } = await runStandardClusterCell(rig, remote, {
    reqId,
    prepareBranch: (target) => {
      pushFixCommit(remote, target);
      writeFileSync(failFetchFlag, "1");
    },
  });
  const version = (cell.fingerprint as CellResult["fingerprint"]).station_version;

  return { rig, branch, folder: cellFolderOf(rig.dir, "alpha", version, { task: "t-1", arm: ARM_MODEL, replicate: 1 }) };
}

function repointSubjectRepo(dir: string, remote: BareRemote, repo: string): void {
  writeScorableExperiment(dir, {
    id: "alpha",
    runsOn: { floor: CLUSTER_FLOOR_NAME, cluster: CLUSTER_ID },
    repo,
    startSha: remote.startSha,
    referenceSha: remote.referenceSha,
    checks: [{ name: "has-app", command: "test -f app.txt" }],
  });
}

async function nextCellWithin({ client }: ScorableClusterRig): Promise<void> {
  const cell = client.nextOfType("experiment.cell");

  await Promise.race([cell.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, RETRY_WAIT_MS))]);
}
