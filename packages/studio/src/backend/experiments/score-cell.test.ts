import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scoreCell, scoreCellLater } from "./score-cell.js";

const scratches: string[] = [];
const LATIN1 = Buffer.from("caf\xe9 au lait\n", "latin1");

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "score-cell-"));

  scratches.push(folder);

  return folder;
}

const git = (repo: string, ...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

function startedRepo(): { checkout: string; startSha: string } {
  const checkout = scratch();

  git(checkout, "init", "-q");
  git(checkout, "commit", "-q", "--allow-empty", "-m", "start");

  return { checkout, startSha: git(checkout, "rev-parse", "HEAD") };
}

const jsonOf = (folder: string, name: string): unknown => JSON.parse(readFileSync(join(folder, name), "utf8"));

describe("scoreCell", () => {
  it("writes a patch that gives back a latin1 file byte for byte when the user's git colours diffs and leaves out prefixes", async () => {
    const { checkout, startSha } = startedRepo();
    const env = { ...process.env, GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "diff.noprefix", GIT_CONFIG_VALUE_0: "true", GIT_CONFIG_KEY_1: "color.ui", GIT_CONFIG_VALUE_1: "always" };

    const folder = scratch();

    writeFileSync(join(checkout, "menu.txt"), LATIN1);
    await scoreCell({ checkout, startSha, subjectRepo: checkout, folder, env });
    const applied = scratch();

    git(applied, "init", "-q");
    git(applied, "apply", join(folder, "diff.patch"));

    expect(readFileSync(join(applied, "menu.txt"))).toEqual(LATIN1);
  });

  it("writes a throwing scorer's error to its own file and still runs the next scorer", async () => {
    const { checkout, startSha } = startedRepo();
    const folder = scratch();
    const copy = join(scratch(), "copy");

    writeFileSync(join(checkout, "made.txt"), "x");
    const scored = await scoreCell({
      checkout, startSha, subjectRepo: checkout, referenceSha: "0".repeat(40), folder, env: process.env,
      checks: { copy, list: [{ name: "has-made", command: "test -f made.txt" }] },
    });

    expect({
      referenceFile: Object.keys(jsonOf(folder, "reference.json") as object),
      scoreError: typeof scored.scoreError,
      passed: (jsonOf(folder, "checks.json") as { checks: { passed: boolean }[] }).checks.map((check) => check.passed),
      copyRemoved: !existsSync(copy),
    }).toEqual({ referenceFile: ["error"], scoreError: "string", passed: [true], copyRemoved: true });
  });
});

describe("scoreCellLater", () => {
  it("keeps the queue running and clears the folder when writing a scorer error fails, while skipping a duplicate already queued", async () => {
    const { checkout, startSha } = startedRepo();
    const missingFolder = join(scratch(), "missing", "cell");
    const nextFolder = scratch();
    const scored: string[] = [];

    writeFileSync(join(checkout, "made.txt"), "x");
    await new Promise<void>((resolve) => {
      scoreCellLater({ checkout, startSha, subjectRepo: checkout, folder: missingFolder, env: process.env }, () => scored.push("missing-first"));
      scoreCellLater({ checkout, startSha, subjectRepo: checkout, folder: nextFolder, env: process.env }, () => {
        scored.push("next-1");
        resolve();
      });
      scoreCellLater({ checkout, startSha, subjectRepo: checkout, folder: nextFolder, env: process.env }, () => scored.push("next-2"));
    });

    mkdirSync(missingFolder, { recursive: true });
    await new Promise<void>((resolve) => {
      scoreCellLater({ checkout, startSha, subjectRepo: checkout, folder: missingFolder, env: process.env }, () => {
        scored.push("missing-retried");
        resolve();
      });
    });

    expect({
      scored,
      nextPatch: existsSync(join(nextFolder, "diff.patch")),
      retriedPatch: existsSync(join(missingFolder, "diff.patch")),
    }).toEqual({
      scored: ["next-1", "missing-retried"],
      nextPatch: true,
      retriedPatch: true,
    });
  });
});
