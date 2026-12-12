import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { baselineOf, type BaselineInput } from "./baseline.js";

const scratches: string[] = [];

function gitIn(repo: string, args: string[]): string {
  return execFileSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.com", ...args], { cwd: repo, encoding: "utf8" }).trim();
}

function scratch(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));

  scratches.push(folder);

  return folder;
}

function inputOf(counter: string): BaselineInput & { repo: string } {
  const { repo, startSha, referenceSha } = subject();
  const root = scratch("baseline-root-");

  return {
    root,
    experiment: "alpha",
    task: "t-1",
    startSha,
    referenceSha,
    files: ["test/a b.txt"],
    command: `echo run >> '${counter}'; cat {files}; exit 1`,
    repo,
    env: process.env,
    baselineFile: join(root, "baseline", "t-1.json"),
  };
}

function subject(): { repo: string; startSha: string; referenceSha: string } {
  const repo = scratch("baseline-repo-");

  gitIn(repo, ["init", "-q"]);
  writeFileSync(join(repo, "seed.txt"), "seed");
  gitIn(repo, ["add", "."]);
  gitIn(repo, ["commit", "-q", "-m", "start"]);
  const startSha = gitIn(repo, ["rev-parse", "HEAD"]);

  mkdirSync(join(repo, "test"));
  writeFileSync(join(repo, "test", "a b.txt"), "acceptance");
  gitIn(repo, ["add", "."]);
  gitIn(repo, ["commit", "-q", "-m", "reference"]);

  return { repo, startSha, referenceSha: gitIn(repo, ["rev-parse", "HEAD"]) };
}

function runsIn(counter: string): number {
  const lines = readFileSync(counter, "utf8").split("\n");

  return lines.filter(Boolean).length;
}

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("baselineOf", () => {
  it("runs the acceptance files from reference_sha on a copy of the start tree, stores baseline/<task>.json and reuses it while its inputs are the same", async () => {
    const counter = join(scratch("baseline-count-"), "runs");
    const input = inputOf(counter);
    const first = await baselineOf(input);
    const again = await baselineOf(input);
    const stored: unknown = JSON.parse(readFileSync(input.baselineFile, "utf8"));
    const expected = { start_sha: input.startSha, reference_sha: input.referenceSha, files: ["test/a b.txt"], command: input.command, red: true, tail: "acceptance" };

    expect({ first, again, stored, runs: runsIn(counter) }).toEqual({ first: expected, again: expected, stored: expected, runs: 1 });
  });

  it("runs again when the reference_sha changed, and removes its copy", async () => {
    const counter = join(scratch("baseline-count-"), "runs");
    const input = inputOf(counter);

    await baselineOf(input);
    gitIn(input.repo, ["commit", "-q", "--allow-empty", "-m", "later"]);
    const referenceSha = gitIn(input.repo, ["rev-parse", "HEAD"]);
    const second = await baselineOf({ ...input, referenceSha });

    expect({ referenceSha: second.reference_sha, runs: runsIn(counter), copy: existsSync(join(input.root, "alpha", "baseline-copy", "t-1")) }).toEqual({ referenceSha, runs: 2, copy: false });
  });
});
