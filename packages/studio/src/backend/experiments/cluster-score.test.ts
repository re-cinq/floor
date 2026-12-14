import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CellResult } from "../../protocol.js";
import { cellCheckoutFolderOf } from "./cell-checkout.js";
import { fetchClusterCellOf, storedUnscoredClusterCellOf, unscoredClusterCellOf } from "./cluster-score.js";

const scratches: string[] = [];
const AUTHOR = ["-c", "user.name=Author", "-c", "user.email=author@example.com"];
const BRANCH = "experiments/alpha/v1/t-1/haiku/rep-1";

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const DONE: CellResult = {
  task: "t-1",
  arm: "haiku",
  replicate: 1,
  permission: "edit",
  fingerprint: { station_version: "v1", prompt_sha256: "p", model: "haiku", cli_version: "cluster:c", start_sha: "s" },
  state: "done",
  outcome: "success",
  produced: [],
  exit_code: null,
  wall_ms: 1,
  started_at: "2026-01-01T00:00:00.000Z",
};

describe("fetchClusterCellOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("checks the pushed branch out in the cell's checkout from a remote and turns a missing, unrelated or failed fetch into the cell's state", async () => {
    const { bare, work, startSha, referenceSha } = remoteWithStart();
    const root = scratch("studio-cluster-root-");
    const input = (repo: string) => ({ root, experiment: "alpha", version: "v1", task: "t-1", arm: "haiku", replicate: 1, startSha, referenceShas: [referenceSha], repo, env: process.env, branch: BRANCH });
    const missing = await fetchClusterCellOf(input(bare));
    const pushed = pushBranch(work, bare);
    const fetched = await fetchClusterCellOf(input(bare));
    const failed = await fetchClusterCellOf(input(join(bare, "gone")));
    const place = { startSha, branch: BRANCH };

    expect({
      missing: missing.pushed,
      fetched: fetched.pushed,
      head: execFileSync("git", ["-C", fetched.checkout, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      checkoutIsTheCells: fetched.checkout === cellCheckoutFolderOf({ root, experiment: "alpha", version: "v1", task: "t-1", arm: "haiku", replicate: 1 }),
      failed: failed.pushed.kind,
      mirrorKept: existsSync(join(root, "alpha", "subject.git")),
      app: readFileSync(join(fetched.checkout, "app.txt"), "utf8"),
      noBranch: unscoredClusterCellOf(DONE, { kind: "missing" }, place),
      unrelated: unscoredClusterCellOf(DONE, { kind: "not-descended" }, place),
      transient: unscoredClusterCellOf(DONE, { kind: "failed", message: "fatal: nope" }, place),
    }).toEqual({
      missing: { kind: "missing" },
      fetched: { kind: "fetched" },
      head: pushed,
      checkoutIsTheCells: true,
      failed: "failed",
      mirrorKept: true,
      app: "fixed",
      noBranch: { ...DONE, outcome: undefined, state: "error", reason: `the agent pushed no branch ${BRANCH}` },
      unrelated: { ...DONE, score_error: `the pushed branch does not start at ${startSha}` },
      transient: { ...DONE, score_error: "fatal: nope" },
    });
  });
});

describe("storedUnscoredClusterCellOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("rewrites cell.json for a branch that was not fetched and leaves a fetched one alone", () => {
    const folder = scratch("studio-cluster-cell-");
    const place = { startSha: "abc", branch: BRANCH };
    const read = () => JSON.parse(readFileSync(join(folder, "cell.json"), "utf8")) as CellResult;
    const fetched = storedUnscoredClusterCellOf(folder, DONE, { kind: "fetched" }, place);
    const exists = existsSync(join(folder, "cell.json"));
    const unrelated = storedUnscoredClusterCellOf(folder, DONE, { kind: "not-descended" }, place);
    const afterUnrelated = read();
    const missing = storedUnscoredClusterCellOf(folder, DONE, { kind: "missing" }, place);

    expect({ fetched, exists, unrelated: afterUnrelated, returned: unrelated, missing: read().reason, missingState: missing.state }).toEqual({
      fetched: DONE,
      exists: false,
      unrelated: { ...DONE, score_error: "the pushed branch does not start at abc" },
      returned: { ...DONE, score_error: "the pushed branch does not start at abc" },
      missing: `the agent pushed no branch ${BRANCH}`,
      missingState: "error",
    });
  });
});

function remoteWithStart(): { bare: string; work: string; startSha: string; referenceSha: string } {
  const bare = scratch("studio-cluster-bare-");
  const work = scratch("studio-cluster-work-");

  gitIn(bare, ["init", "--bare", "-q"]);
  gitIn(bare, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
  gitIn(work, ["init", "-q"]);
  const startSha = commit(work, "app.txt", "broken");

  gitIn(work, ["push", "-q", bare, "HEAD:refs/heads/main"]);
  const referenceSha = commit(work, "ref.txt", "ref");

  gitIn(work, ["push", "-q", bare, "HEAD:refs/heads/ref"]);
  gitIn(work, ["reset", "-q", "--hard", startSha]);

  return { bare, work, startSha, referenceSha };
}

function pushBranch(work: string, bare: string): string {
  const sha = commit(work, "app.txt", "fixed");

  gitIn(work, ["push", "-q", bare, `HEAD:refs/heads/${BRANCH}`]);

  return sha;
}

function commit(repo: string, file: string, text: string): string {
  writeFileSync(join(repo, file), text);
  gitIn(repo, ["add", file]);
  gitIn(repo, [...AUTHOR, "commit", "-q", "-m", file]);

  return gitIn(repo, ["rev-parse", "HEAD"]);
}

function scratch(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));

  scratches.push(folder);

  return folder;
}

function gitIn(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
