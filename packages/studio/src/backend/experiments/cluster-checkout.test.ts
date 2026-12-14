import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchPushedBranchOf } from "./cluster-checkout.js";

const scratches: string[] = [];
const AUTHOR = ["-c", "user.name=Author", "-c", "user.email=author@example.com"];
const BRANCH = "experiments/alpha/v1/t-1/haiku/rep-1";

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("fetchPushedBranchOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("fetches the pushed branch into the checkout and tells a missing, an unrelated and a failing branch apart", async () => {
    const { bare, work, startSha } = remoteWithStart();
    const input = (repo: string) => ({ checkout: checkoutAt(startSha, bare), repo, branch: BRANCH, startSha, env: process.env });
    const found: Record<string, unknown> = { missing: await fetchPushedBranchOf(input(bare)) };
    const pushed = pushBranch(work, bare, "fixed");
    const fetchedInput = input(bare);

    found.fetched = await fetchPushedBranchOf(fetchedInput);
    pushOrphan(bare);
    found.unrelated = await fetchPushedBranchOf(input(bare));
    found.failed = await fetchPushedBranchOf(input(join(bare, "gone")));

    expect({
      ...found,
      head: gitIn(fetchedInput.checkout, ["rev-parse", "HEAD"]),
      app: readFileSync(join(fetchedInput.checkout, "app.txt"), "utf8"),
    }).toEqual({
      missing: { kind: "missing" },
      fetched: { kind: "fetched" },
      head: pushed,
      app: "fixed",
      unrelated: { kind: "not-descended" },
      failed: { kind: "failed", message: expect.stringContaining("gone") },
    });
  });
});

function remoteWithStart(): { bare: string; work: string; startSha: string } {
  const bare = scratch("studio-cluster-bare-");
  const work = scratch("studio-cluster-work-");

  gitIn(bare, ["init", "--bare", "-q"]);
  gitIn(work, ["init", "-q"]);
  const startSha = commit(work, "app.txt", "broken");

  gitIn(work, ["push", "-q", bare, "HEAD:refs/heads/main"]);

  return { bare, work, startSha };
}

function checkoutAt(startSha: string, bare: string): string {
  const checkout = scratch("studio-cluster-checkout-");

  gitIn(checkout, ["init", "-q"]);
  gitIn(checkout, ["fetch", "-q", bare, startSha]);
  gitIn(checkout, ["checkout", "-q", "--detach", startSha]);

  return checkout;
}

function pushBranch(work: string, bare: string, text: string): string {
  const sha = commit(work, "app.txt", text);

  gitIn(work, ["push", "-q", bare, `HEAD:refs/heads/${BRANCH}`]);

  return sha;
}

function pushOrphan(bare: string): void {
  const orphan = scratch("studio-cluster-orphan-");

  gitIn(orphan, ["init", "-q"]);
  commit(orphan, "app.txt", "other");
  gitIn(orphan, ["push", "-q", "--force", bare, `HEAD:refs/heads/${BRANCH}`]);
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
