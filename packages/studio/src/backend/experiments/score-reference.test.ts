import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { jaccardOf, referenceOf } from "./score-reference.js";

const scratches: string[] = [];

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function git(repo: string, args: string[]): string {
  return execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
}

function newRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), "score-reference-"));

  scratches.push(repo);
  git(repo, ["init", "-q"]);

  return repo;
}

function commit(repo: string, files: Record<string, string>): string {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(repo, name), text);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "c"]);

  return git(repo, ["rev-parse", "HEAD"]);
}

describe("jaccardOf", () => {
  it("is shared over all files of both, 1 when both are empty and 0 when one side is", () => {
    expect([jaccardOf(["a", "b"], ["b", "c"]), jaccardOf([], []), jaccardOf([], ["b"])]).toEqual([1 / 3, 1, 0]);
  });
});

describe("referenceOf", () => {
  it("lists sorted files with line counts for the agent's tree and the files the reference changed", async () => {
    const repo = newRepo();
    const start = commit(repo, { "z.txt": "z\n" });
    const reference = commit(repo, { "b.txt": "b\n", "c.txt": "c\n" });

    git(repo, ["checkout", "-q", start]);
    writeFileSync(join(repo, "b.txt"), "1\n2\n");
    writeFileSync(join(repo, "a.txt"), "a\n");
    git(repo, ["add", "-A"]);

    expect(await referenceOf({ checkout: repo, subjectRepo: repo, startSha: start, referenceSha: reference, env: process.env })).toEqual({
      files: ["a.txt", "b.txt"],
      additions: 3,
      deletions: 0,
      reference_files: ["b.txt", "c.txt"],
      jaccard_files: 1 / 3,
    });
  });
});
